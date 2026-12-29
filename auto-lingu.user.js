// ==UserScript==
// @name         幻风灵谷挂机助手
// @namespace    https://github.com/rzj0506/auto-lingu
// @version      1.0.0
// @description  自动按普攻 J，沿用游戏内的出招顺序。
// @match        https://summon-gorge.github.io/*
// @run-at       document-idle
// @noframes
// @grant        unsafeWindow
// @homepageURL  https://github.com/rzj0506/auto-lingu
// @updateURL    https://raw.githubusercontent.com/rzj0506/auto-lingu/main/auto-lingu.user.js
// @downloadURL  https://raw.githubusercontent.com/rzj0506/auto-lingu/main/auto-lingu.user.js
// ==/UserScript==

(() => {
    "use strict";

    const canvas = document.querySelector("canvas#canvas");
    if (!canvas) return;

    const pressMs = 90;
    const releaseMs = 160;
    let onFrame = null;
    let frameId = null;
    let attackPressed = false;
    let manualAttack = false;
    let nextChangeAt = 0;

    const button = document.createElement("button");
    button.type = "button";
    button.title = "F8 开关挂机";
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

    function updateButton() {
        const running = onFrame !== null;
        button.textContent = running ? "挂机：开" : "挂机：关";
        button.setAttribute("aria-pressed", String(running));
        button.style.backgroundColor = running ? "#245a43" : "#212c46";
    }

    function gameReady() {
        return canvas.isConnected && document.getElementById("cover")?.hidden !== false;
    }

    function gameAcceptsInput() {
        const active = document.activeElement;
        return gameReady()
            && document.getElementById("appbox")?.hidden !== false
            && !document.getElementById("typing")
            && (active === canvas || active === document.body || active === document.documentElement);
    }

    function sendAttack(type) {
        canvas.dispatchEvent(new KeyboardEvent(type, {
            key: "j",
            code: "KeyJ",
            keyCode: 74,
            which: 74,
            bubbles: true,
            cancelable: true,
        }));
    }

    function releaseAttack() {
        if (!attackPressed) return;
        attackPressed = false;
        sendAttack("keyup");
    }

    function tick(now) {
        frameId = null;

        if (manualAttack || !gameAcceptsInput()) {
            releaseAttack();
            nextChangeAt = 0;
        } else if (now >= nextChangeAt) {
            if (attackPressed) {
                releaseAttack();
                nextChangeAt = now + releaseMs;
            } else {
                attackPressed = true;
                sendAttack("keydown");
                nextChangeAt = now + pressMs;
            }
        }

        // 游戏页面的帧调度也负责切到后台时的计时。
        if (onFrame) frameId = unsafeWindow.requestAnimationFrame(onFrame);
    }

    function stop() {
        onFrame = null;
        if (frameId !== null) unsafeWindow.cancelAnimationFrame(frameId);
        frameId = null;
        releaseAttack();
        updateButton();
    }

    function toggle() {
        if (onFrame) {
            stop();
        } else {
            if (!gameReady()) return;
            nextChangeAt = 0;
            const callback = (now) => {
                if (onFrame === callback) tick(now);
            };
            onFrame = callback;
            frameId = unsafeWindow.requestAnimationFrame(callback);
            updateButton();
        }
    }

    function isAttackKey(event) {
        return event.code === "KeyJ" || event.key === "j" || event.key === "J";
    }

    button.addEventListener("click", () => {
        if (gameReady()) canvas.focus({ preventScroll: true });
        toggle();
    });

    window.addEventListener("keydown", (event) => {
        if (!event.isTrusted) return;

        if (isAttackKey(event)) {
            manualAttack = true;
            releaseAttack();
            return;
        }

        if (event.code !== "F8" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (!onFrame && !gameAcceptsInput()) return;

        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) toggle();
    }, true);

    window.addEventListener("keyup", (event) => {
        if (event.isTrusted && isAttackKey(event)) manualAttack = false;
    }, true);

    window.addEventListener("blur", () => {
        manualAttack = false;
        releaseAttack();
        nextChangeAt = 0;
    });

    window.addEventListener("pagehide", stop);

    updateButton();
    document.body.append(button);
})();
