"use strict";

const HINT_KEYS     = ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"];
const MAX_HINT_ITEMS = 10;
const STORAGE_KEYS  = {
  KEY_SHORTCUTS: "mfw.keyShortcuts"
};

const MESSAGE_TYPES = {
  GET_HINTS:          "GET_HINTS",
  RESTORE_HINT_INDEX: "RESTORE_HINT_INDEX",
  GET_KEY_SHORTCUTS:  "GET_KEY_SHORTCUTS",
  SET_KEY_SHORTCUT:   "SET_KEY_SHORTCUT",
  DELETE_KEY_SHORTCUT: "DELETE_KEY_SHORTCUT"
};

/**
 * 共通レスポンスを作成する。
 * @param {boolean} ok
 * @param {string} message
 * @param {object} data
 * @returns {{ok:boolean,message:string,data:object}}
 */
function createResponse(ok, message, data = {}) {
  return { ok, message, data };
}

/**
 * 閉じたタブセッションをヒント形式へ変換する。
 * @param {chrome.sessions.Session[]} sessions
 * @returns {Array<{index:number,title:string,url:string,favicon:string}>}
 */
function toHintItems(sessions) {
  const items = [];
  for (let i = 0; i < sessions.length; i += 1) {
    const session = sessions[i];
    if (!session || !session.tab) continue;

    items.push({
      index:   items.length,
      title:   session.tab.title || "Untitled",
      url:     session.tab.url   || "",
      favicon: session.tab.favIconUrl || ""
    });

    if (items.length >= MAX_HINT_ITEMS) break;
  }

  while (items.length < MAX_HINT_ITEMS) {
    items.push({ index: items.length, title: "(empty)", url: "", favicon: "" });
  }

  return items;
}

/**
 * 最近閉じたタブのヒント情報を返す。
 * @returns {Promise<{ok:boolean,message:string,data:object}>}
 */
async function getHints() {
  const sessions    = await chrome.sessions.getRecentlyClosed({ maxResults: 25 });
  const tabSessions = sessions.filter((s) => s && s.tab);
  return createResponse(true, "OK: hints loaded", {
    keys:  HINT_KEYS,
    items: toHintItems(tabSessions)
  });
}

/**
 * ヒントキーのインデックスでタブを復元する。
 * @param {number} hintIndex
 * @returns {Promise<{ok:boolean,message:string,data:object}>}
 */
async function restoreByHintIndex(hintIndex) {
  if (!Number.isInteger(hintIndex) || hintIndex < 0 || hintIndex >= MAX_HINT_ITEMS) {
    return createResponse(false, "CMD-003: invalid hint index");
  }

  const sessions = await chrome.sessions.getRecentlyClosed({ maxResults: 25 });
  const tabsOnly = sessions.filter((s) => s && s.tab);
  const target   = tabsOnly[hintIndex];

  // sessionId は tab オブジェクトの中にある
  const sessionId = target && target.tab && target.tab.sessionId;
  if (!sessionId) {
    return createResponse(false, "CMD-005: hint target not found");
  }

  await chrome.sessions.restore(sessionId);
  return createResponse(true, `OK: restored by hint ${HINT_KEYS[hintIndex]}`);
}

/**
 * キーショートカット設定を全件取得する。
 * @returns {Promise<{ok:boolean,message:string,data:object}>}
 */
async function getKeyShortcuts() {
  const store     = await chrome.storage.local.get(STORAGE_KEYS.KEY_SHORTCUTS);
  const shortcuts = store[STORAGE_KEYS.KEY_SHORTCUTS] || {};
  return createResponse(true, "OK: shortcuts loaded", { shortcuts });
}

/**
 * キーショートカットを保存する。
 * @param {{key:string,label:string,urls:string[]}} payload
 * @returns {Promise<{ok:boolean,message:string,data:object}>}
 */
async function setKeyShortcut(payload) {
  const key   = ((payload && payload.key) || "").toUpperCase();
  const label = ((payload && payload.label) || "").trim();
  const urls  = Array.isArray(payload && payload.urls) ? payload.urls : [];

  // Q〜P はヒント復元用に予約
  if (HINT_KEYS.includes(key)) {
    return createResponse(false, `CMD-003: key ${key} is reserved for hint restore`);
  }

  if (!key || !/^[A-Z0-9`\-=\[\];',./\\]$/.test(key)) {
    return createResponse(false, "CMD-003: invalid key for shortcut");
  }

  const validUrls = urls.filter((url) => {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch (_) { return false; }
  });

  if (validUrls.length === 0) {
    return createResponse(false, "CMD-003: no valid URLs provided");
  }

  const store     = await chrome.storage.local.get(STORAGE_KEYS.KEY_SHORTCUTS);
  const shortcuts = store[STORAGE_KEYS.KEY_SHORTCUTS] || {};

  shortcuts[key] = {
    key,
    label:     label || validUrls[0],
    urls:      validUrls,
    updatedAt: new Date().toISOString()
  };

  await chrome.storage.local.set({ [STORAGE_KEYS.KEY_SHORTCUTS]: shortcuts });
  return createResponse(true, `OK: shortcut ${key} saved`, { key, urls: validUrls });
}

/**
 * キーショートカットを削除する。
 * @param {{key:string}} payload
 * @returns {Promise<{ok:boolean,message:string,data:object}>}
 */
async function deleteKeyShortcut(payload) {
  const key = ((payload && payload.key) || "").toUpperCase();
  if (!key) return createResponse(false, "CMD-003: missing key");

  const store     = await chrome.storage.local.get(STORAGE_KEYS.KEY_SHORTCUTS);
  const shortcuts = store[STORAGE_KEYS.KEY_SHORTCUTS] || {};

  if (!shortcuts[key]) {
    return createResponse(false, `CMD-005: shortcut ${key} not found`);
  }

  delete shortcuts[key];
  await chrome.storage.local.set({ [STORAGE_KEYS.KEY_SHORTCUTS]: shortcuts });
  return createResponse(true, `OK: shortcut ${key} deleted`);
}

/**
 * メッセージルーター。
 * @param {{type:string,payload?:object}} message
 * @returns {Promise<{ok:boolean,message:string,data:object}>}
 */
async function handleMessage(message) {
  const type = message && message.type;

  if (type === MESSAGE_TYPES.GET_HINTS)           return getHints();
  if (type === MESSAGE_TYPES.RESTORE_HINT_INDEX)  return restoreByHintIndex(message.payload && message.payload.index);
  if (type === MESSAGE_TYPES.GET_KEY_SHORTCUTS)   return getKeyShortcuts();
  if (type === MESSAGE_TYPES.SET_KEY_SHORTCUT)    return setKeyShortcut(message.payload || {});
  if (type === MESSAGE_TYPES.DELETE_KEY_SHORTCUT) return deleteKeyShortcut(message.payload || {});

  return createResponse(false, `CMD-001: unknown message type ${type || "(empty)"}`);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((response) => sendResponse(response))
    .catch((error) => {
      sendResponse(createResponse(false, `CMD-004: ${error.message || "unexpected error"}`));
    });
  return true;
});
