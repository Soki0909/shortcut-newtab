(function initShortcutNewTab() {
  "use strict";

  // =====================================================
  // 定数
  // =====================================================

  /** Q〜P（上段10キー）はヒント復元専用 */
  const HINT_KEYS = ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"];

  /**
   * 物理キーコード → キー文字。
   * 全角入力モードでも event.code は物理キーを返すため確実に検出できる。
   */
  const CODE_TO_KEY = {};
  ["Q","W","E","R","T","Y","U","I","O","P",
   "A","S","D","F","G","H","J","K","L",
   "Z","X","C","V","B","N","M"].forEach((k) => {
    CODE_TO_KEY[`Key${k}`] = k;
  });

  const KEYBOARD_ROWS = [
    ["Q","W","E","R","T","Y","U","I","O","P"],
    ["A","S","D","F","G","H","J","K","L"],
    ["Z","X","C","V","B","N","M"]
  ];

  const MESSAGE_TYPES = {
    GET_HINTS:           "GET_HINTS",
    RESTORE_HINT_INDEX:  "RESTORE_HINT_INDEX",
    GET_KEY_SHORTCUTS:   "GET_KEY_SHORTCUTS",
    SET_KEY_SHORTCUT:    "SET_KEY_SHORTCUT",
    DELETE_KEY_SHORTCUT: "DELETE_KEY_SHORTCUT"
  };

  // =====================================================
  // DOM 参照
  // =====================================================
  const focusAnchor       = document.getElementById("focus-anchor");
  const searchInput       = document.getElementById("search-input");
  const keyboardLayout    = document.getElementById("keyboard-layout");
  const btnEditMode       = document.getElementById("btn-edit-mode");
  const editPanel         = document.getElementById("edit-panel");
  const editKeyDisplay    = document.getElementById("edit-key-display");
  const editKeyHidden     = document.getElementById("edit-key");
  const editLabelInput    = document.getElementById("edit-label");
  const urlsList          = document.getElementById("urls-list");
  const btnAddUrl         = document.getElementById("btn-add-url");
  const btnSaveShortcut   = document.getElementById("btn-save-shortcut");
  const btnDeleteShortcut = document.getElementById("btn-delete-shortcut");
  const btnCancelEdit     = document.getElementById("btn-cancel-edit");

  // =====================================================
  // 状態
  // =====================================================
  let isEditMode       = false;
  let currentHintItems = [];
  let currentShortcuts = {};

  // =====================================================
  // ユーティリティ
  // =====================================================

  /**
   * Service Worker へメッセージを送信する（Promise ラッパー）。
   * @param {object} message
   * @returns {Promise<any>}
   */
  function sendMessage(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        const err = chrome.runtime.lastError;
        if (err) { reject(new Error(err.message)); return; }
        resolve(response);
      });
    });
  }

  /**
   * フォーカスアンカーへフォーカスを移す。
   * 検索フォーム入力中・編集パネル表示中は何もしない。
   */
  function keepAnchorFocus() {
    if (!editPanel.hidden) return;
    if (document.activeElement === searchInput) return;
    if (document.activeElement !== focusAnchor) {
      focusAnchor.focus({ preventScroll: true });
    }
  }

  /**
   * Chrome NTP はページロード後にアドレスバーへフォーカスを奪うため、
   * 複数タイミングでリトライしてフォーカスアンカーを確保する。
   */
  function scheduleInitialFocus() {
    keepAnchorFocus();
    [50, 150, 300, 600].forEach((ms) => setTimeout(keepAnchorFocus, ms));
  }

  // =====================================================
  // アクション
  // =====================================================

  /**
   * ヒントキーインデックスでタブを復元する。
   * @param {number} index
   */
  async function doRestoreByHintIndex(index) {
    try {
      const response = await sendMessage({
        type: MESSAGE_TYPES.RESTORE_HINT_INDEX,
        payload: { index }
      });
      if (response && response.ok) await refreshAll();
    } catch (_) {}
  }

  /**
   * ショートカットに設定された URL を開く。
   * @param {{label:string,urls:string[]}} shortcut
   */
  async function doOpenShortcutUrls(shortcut) {
    if (!shortcut || !Array.isArray(shortcut.urls) || shortcut.urls.length === 0) return;
    try {
      for (let i = 0; i < shortcut.urls.length; i += 1) {
        await chrome.tabs.create({ url: shortcut.urls[i], active: i === 0 });
      }
    } catch (_) {}
  }

  // =====================================================
  // データ取得
  // =====================================================

  async function refreshHints() {
    try {
      const response = await sendMessage({ type: MESSAGE_TYPES.GET_HINTS });
      if (response && response.ok) {
        currentHintItems = (response.data && response.data.items) || [];
      }
    } catch (_) {}
  }

  async function refreshShortcuts() {
    try {
      const response = await sendMessage({ type: MESSAGE_TYPES.GET_KEY_SHORTCUTS });
      if (response && response.ok) {
        currentShortcuts = (response.data && response.data.shortcuts) || {};
      }
    } catch (_) {}
  }

  /** ヒント＋ショートカットを再取得してキーボードを再描画する */
  async function refreshAll() {
    await Promise.all([refreshHints(), refreshShortcuts()]);
    renderKeyboard();
  }

  // =====================================================
  // キーボード UI レンダリング
  // =====================================================

  /**
   * 1つのキーキャップ DOM 要素を生成する。
   * @param {string} key
   * @returns {HTMLElement}
   */
  function createKeyCap(key) {
    const isHint     = HINT_KEYS.includes(key);
    const hintIndex  = isHint ? HINT_KEYS.indexOf(key) : -1;
    const hintItem   = isHint ? (currentHintItems[hintIndex] || null) : null;
    const shortcut   = !isHint ? (currentShortcuts[key] || null) : null;
    const hasContent = isHint ? Boolean(hintItem && hintItem.url) : Boolean(shortcut);

    const cap = document.createElement("div");
    cap.className = "key-cap";
    cap.dataset.key = key;
    cap.setAttribute("role", "button");
    cap.setAttribute("tabindex", "-1");
    cap.classList.add(isHint ? "key-hint" : "key-shortcut");
    cap.classList.add(hasContent ? "key--filled" : "key--empty");

    // 物理キーラベル
    const labelEl = document.createElement("span");
    labelEl.className   = "key-label";
    labelEl.textContent = key;
    cap.appendChild(labelEl);

    // コンテンツ
    if (isHint && hasContent) {
      if (hintItem.favicon) {
        const img = document.createElement("img");
        img.className = "key-favicon";
        img.src       = hintItem.favicon;
        img.alt       = "";
        img.width     = 14;
        img.height    = 14;
        img.onerror   = () => { img.style.display = "none"; };
        cap.appendChild(img);
      }
      const desc = document.createElement("span");
      desc.className   = "key-desc";
      desc.textContent = hintItem.title || "";
      cap.title = `${hintItem.title}\n${hintItem.url}`;
      cap.appendChild(desc);

    } else if (!isHint && hasContent) {
      const desc = document.createElement("span");
      desc.className   = "key-desc";
      desc.textContent = shortcut.label || shortcut.urls[0] || "";
      if (shortcut.urls.length > 1) {
        const badge = document.createElement("span");
        badge.className   = "key-badge";
        badge.textContent = `×${shortcut.urls.length}`;
        cap.appendChild(badge);
      }
      cap.title = shortcut.urls.join("\n");
      cap.appendChild(desc);

    } else if (!isHint && !hasContent) {
      const plus = document.createElement("span");
      plus.className   = "key-desc key-plus";
      plus.textContent = "+";
      cap.appendChild(plus);
    }

    // クリック: ヒントは復元、ショートカットは実行 or 編集フォームを開く
    cap.addEventListener("click", () => {
      if (isHint) {
        if (!isEditMode && hasContent) doRestoreByHintIndex(hintIndex);
        return;
      }
      if (isEditMode || !hasContent) {
        openEditForm(key);
      } else {
        doOpenShortcutUrls(shortcut);
      }
    });

    return cap;
  }

  /** キーボードレイアウト全体を再描画する */
  function renderKeyboard() {
    keyboardLayout.textContent = "";
    for (let r = 0; r < KEYBOARD_ROWS.length; r += 1) {
      const row   = KEYBOARD_ROWS[r];
      const rowEl = document.createElement("div");
      rowEl.className = "key-row";
      for (let c = 0; c < row.length; c += 1) {
        rowEl.appendChild(createKeyCap(row[c]));
      }
      keyboardLayout.appendChild(rowEl);
    }
  }

  // =====================================================
  // 設定フォーム
  // =====================================================

  /**
   * URL 入力行を1つ生成する。
   * @param {string} urlValue
   * @returns {HTMLElement}
   */
  function createUrlEntry(urlValue) {
    const entry = document.createElement("div");
    entry.className = "url-entry";

    const inp = document.createElement("input");
    inp.className   = "form-input url-input";
    inp.type        = "url";
    inp.placeholder = "https://example.com";
    inp.value       = urlValue || "";

    const removeBtn = document.createElement("button");
    removeBtn.className = "btn-url-remove";
    removeBtn.type      = "button";
    removeBtn.setAttribute("aria-label", "削除");
    removeBtn.textContent = "✕";
    removeBtn.addEventListener("click", () => {
      if (urlsList.querySelectorAll(".url-entry").length > 1) entry.remove();
    });

    entry.appendChild(inp);
    entry.appendChild(removeBtn);
    return entry;
  }

  /**
   * 編集フォームを開く。
   * @param {string} key
   */
  function openEditForm(key) {
    const existing = currentShortcuts[key] || null;
    editKeyHidden.value        = key;
    editKeyDisplay.textContent = key;
    editLabelInput.value       = existing ? (existing.label || "") : "";

    urlsList.textContent = "";
    const urls = (existing && existing.urls && existing.urls.length > 0) ? existing.urls : [""];
    for (let i = 0; i < urls.length; i += 1) {
      urlsList.appendChild(createUrlEntry(urls[i]));
    }

    editPanel.hidden = false;
    editPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    editLabelInput.focus();
  }

  /** 編集フォームを閉じる */
  function closeEditForm() {
    editPanel.hidden           = true;
    editKeyHidden.value        = "";
    editKeyDisplay.textContent = "?";
    editLabelInput.value       = "";
    urlsList.textContent       = "";
    urlsList.appendChild(createUrlEntry(""));
  }

  /** 編集フォームを保存する */
  async function saveEditForm() {
    const key   = editKeyHidden.value.toUpperCase();
    const label = editLabelInput.value.trim();
    const inputs = urlsList.querySelectorAll(".url-input");
    const urls = [];
    for (let i = 0; i < inputs.length; i += 1) {
      const v = (inputs[i].value || "").trim();
      if (v) urls.push(v);
    }
    if (urls.length === 0) return;

    try {
      const response = await sendMessage({
        type: MESSAGE_TYPES.SET_KEY_SHORTCUT,
        payload: { key, label, urls }
      });
      if (response && response.ok) {
        closeEditForm();
        await refreshAll();
      }
    } catch (_) {}
  }

  /** 編集フォームのキーを削除する */
  async function deleteFromEditForm() {
    const key = editKeyHidden.value.toUpperCase();
    if (!key) return;
    try {
      const response = await sendMessage({
        type: MESSAGE_TYPES.DELETE_KEY_SHORTCUT,
        payload: { key }
      });
      if (response && response.ok) {
        closeEditForm();
        await refreshAll();
      }
    } catch (_) {}
  }

  /** 編集モードを切り替える */
  function toggleEditMode() {
    isEditMode = !isEditMode;
    btnEditMode.textContent = isEditMode ? "✕ 完了" : "✏ 編集";
    btnEditMode.classList.toggle("btn-edit-mode--active", isEditMode);
    keyboardLayout.classList.toggle("keyboard--edit-mode", isEditMode);
    if (!isEditMode) closeEditForm();
  }

  // =====================================================
  // イベントリスナー
  // =====================================================

  /**
   * グローバルキーダウン。
   * event.code を使うことで全角入力モードでも物理キーを確実に検出する。
   */
  document.addEventListener("keydown", (event) => {
    // 修飾キー付き・IME 変換中は無視
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.isComposing) return;

    // 編集フォームが開いている場合は Escape のみ処理
    if (!editPanel.hidden) {
      if (event.code === "Escape") {
        event.preventDefault();
        closeEditForm();
      }
      return;
    }

    // / キーで検索フォームにフォーカス
    if (event.code === "Slash") {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
      return;
    }

    // 英字キーのショートカット（全角対応: event.code 使用）
    const key = CODE_TO_KEY[event.code];
    if (!key) return;

    event.preventDefault();

    if (HINT_KEYS.includes(key)) {
      doRestoreByHintIndex(HINT_KEYS.indexOf(key));
      return;
    }

    if (currentShortcuts[key]) {
      doOpenShortcutUrls(currentShortcuts[key]);
    }
  });

  // 検索フォームからフォーカスが外れたらアンカーに戻す
  searchInput.addEventListener("blur", () => {
    setTimeout(keepAnchorFocus, 0);
  });

  btnEditMode.addEventListener("click", toggleEditMode);

  btnAddUrl.addEventListener("click", () => {
    urlsList.appendChild(createUrlEntry(""));
    const last = urlsList.querySelector(".url-entry:last-child .url-input");
    if (last) last.focus();
  });

  btnSaveShortcut.addEventListener("click",   saveEditForm);
  btnDeleteShortcut.addEventListener("click", deleteFromEditForm);
  btnCancelEdit.addEventListener("click",     closeEditForm);

  // フォーカスアンカー維持
  focusAnchor.addEventListener("blur", () => { setTimeout(keepAnchorFocus, 0); });
  window.addEventListener("focus",    () => { setTimeout(keepAnchorFocus, 0); });
  window.addEventListener("mousedown", (event) => {
    const tag = (event.target && event.target.tagName) || "";
    if (tag === "INPUT" || tag === "BUTTON" || tag === "SELECT" || tag === "TEXTAREA") return;
    setTimeout(keepAnchorFocus, 0);
  });

  // =====================================================
  // 初期化
  // =====================================================
  urlsList.appendChild(createUrlEntry(""));
  refreshAll().then(() => scheduleInitialFocus());
})();
