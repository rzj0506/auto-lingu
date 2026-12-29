// ==UserScript==
// @name         幻风灵谷挂机助手
// @namespace    https://github.com/rzj0506/auto-lingu
// @version      1.1.0
// @description  通过游戏内置的自动练功寻怪、转向，并依照游戏设置出招。
// @match        https://summon-gorge.github.io/*
// @run-at       document-start
// @sandbox      raw
// @noframes
// @grant        none
// @homepageURL  https://github.com/rzj0506/auto-lingu
// @updateURL    https://raw.githubusercontent.com/rzj0506/auto-lingu/main/auto-lingu.user.js
// @downloadURL  https://raw.githubusercontent.com/rzj0506/auto-lingu/main/auto-lingu.user.js
// ==/UserScript==

(() => {
    "use strict";

    if (location.pathname !== "/" && location.pathname !== "/index.html") return;

    const statusKey = "sg_auto";
    const defaultTitle = "F8 切换游戏内置自动练功（游戏默认键 B）";
    let hunting = false;
    let pending = null;

    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", "挂机");
    button.style.cssText = [
        "position:fixed",
        "right:12px",
        "bottom:12px",
        "z-index:40",
        "padding:6px 12px",
        "color:#fff",
        "background:#212c46",
        "border:1px solid #8698b3",
        "border-radius:6px",
        "font:14px/1.4 system-ui,sans-serif",
        "cursor:pointer",
    ].join(";");

    function updateButton(text, title = defaultTitle) {
        button.textContent = text ?? (hunting ? "挂机：开" : "挂机：关");
        button.title = title;
        button.setAttribute("aria-pressed", String(hunting));
        button.style.backgroundColor = hunting ? "#245a43" : "#212c46";
    }

    function inputCanvas() {
        const canvas = document.querySelector("canvas#canvas");
        const active = document.activeElement;
        if (!canvas || document.getElementById("cover")?.hidden === false
            || document.getElementById("appbox")?.hidden === false || document.getElementById("typing")) {
            return null;
        }
        return active === canvas || active === button || active === document.body
            || active === document.documentElement ? canvas : null;
    }

    function toggleHunt(canvas) {
        if (pending !== null) return;

        updateButton("挂机：切换中");
        pending = setTimeout(() => {
            pending = null;
            updateButton("挂机未切换", "请确认已进入地图、已解锁自动练功，且游戏的自动键为 B。");
        }, 1500);

        canvas.focus({ preventScroll: true });
        for (const type of ["keydown", "keyup"]) {
            canvas.dispatchEvent(new KeyboardEvent(type, {
                key: "b",
                code: "KeyB",
                bubbles: true,
                cancelable: true,
            }));
        }
    }

    // 只使用当前页面的状态写入，避免把其他标签或上次游戏的状态当成当前状态。
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
        const result = Reflect.apply(setItem, this, arguments);
        if (key === statusKey && this === window.localStorage && (value === "1" || value === "")) {
            hunting = value === "1";
            clearTimeout(pending);
            pending = null;
            updateButton();
        }
        return result;
    };

    button.addEventListener("click", () => {
        const canvas = inputCanvas();
        if (canvas) toggleHunt(canvas);
    });

    window.addEventListener("keydown", (event) => {
        if (!event.isTrusted || event.code !== "F8" || event.isComposing
            || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const canvas = inputCanvas();
        if (!canvas) return;

        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) toggleHunt(canvas);
    }, true);

    updateButton();
    const mountButton = () => {
        if (document.querySelector("canvas#canvas")) document.body.append(button);
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", mountButton, { once: true });
    } else {
        mountButton();
    }
})();
