// ==UserScript==
// @name         幻风灵谷挂机助手
// @namespace    https://github.com/rzj0506/auto-lingu
// @version      2.0.0
// @description  独立找怪、走位和转向，确认目标后按 J 触发游戏出招。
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

    const bridgeName = "__autoLinguObserver";
    const observerFile = "auto_lingu_observer.gd";

    // Add a read-only observer through Godot's project override. The game pack is loaded as usual.
    const observer = `extends Node

const SAMPLE_INTERVAL := 0.05
var bridge: Variant
var elapsed := 0.0

func _ready() -> void:
    process_mode = Node.PROCESS_MODE_ALWAYS
    if Engine.has_singleton("JavaScriptBridge"):
        var javascript: Variant = Engine.get_singleton("JavaScriptBridge")
        bridge = javascript.get_interface("__autoLinguObserver")
    if bridge != null:
        bridge.connected()

func _physics_process(delta: float) -> void:
    if bridge == null or bridge.enabled != true:
        elapsed = 0.0
        return
    elapsed += delta
    if elapsed < SAMPLE_INTERVAL:
        return
    elapsed = 0.0
    bridge.sample(JSON.stringify(observe()))

func has_key(action: StringName, key: Key) -> bool:
    if not InputMap.has_action(action):
        return false
    for event in InputMap.action_get_events(action):
        if event is InputEventKey and (event.physical_keycode == key or event.keycode == key):
            return true
    return false

func observe() -> Dictionary:
    var tree := get_tree()
    var player := tree.get_first_node_in_group("player") as CharacterBody2D
    var state := get_node_or_null("/root/GameState")
    if player == null or state == null or not state.has_method("move_info"):
        return {"status": "waiting"}
    if state.get("auto_hunt") or state.get("auto_quest") not in [null, ""]:
        return {"status": "native"}
    var focus := player.get_viewport().gui_get_focus_owner()
    if tree.paused or state.get("traveling") or state.get("warping") or state.get("in_dialog") or state.get("menu_open") or player.get("is_defeated") or focus is LineEdit or focus is TextEdit:
        return {"status": "paused"}
    if not has_key(&"attack", KEY_J):
        return {"status": "binding"}

    var facing: Variant = player.get("facing")
    var attack: Variant = state.call("move_info", "attack")
    if not (facing is int or facing is float) or not attack is Dictionary:
        return {"status": "waiting"}

    var targets: Array = []
    for entry in tree.get_nodes_in_group("monsters"):
        var monster := entry as Node2D
        if monster == null or not monster.is_visible_in_tree() or not monster.has_method("get_hit_position"):
            continue
        var hp: Variant = monster.get("hp")
        if not (hp is int or hp is float) or hp <= 0 or monster.get("guarded") or monster.get("closed"):
            continue
        var hit: Vector2 = monster.call("get_hit_position")
        var size: Variant = monster.get("body_size")
        targets.append({
            "id": str(monster.get_instance_id()),
            "x": hit.x,
            "y": hit.y,
            "feetY": monster.global_position.y,
            "size": clampf(float(size), 1.0, 4.0) if size is float or size is int else 1.0
        })

    return {
        "status": "ready",
        "scene": str(tree.current_scene.get_instance_id()) if tree.current_scene != null else "",
        "x": player.global_position.x,
        "y": player.global_position.y,
        "facing": facing,
        "reach": float(attack.get("range", 0.0)),
        "onFloor": player.is_on_floor(),
        "onWall": player.is_on_wall(),
        "canJump": has_key(&"jump", KEY_SPACE),
        "busy": bool(player.get("spinning")) or (player.has_method("_mid_swing") and bool(player.call("_mid_swing"))),
        "targets": targets
    }
`;

    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", "独立挂机");
    button.style.cssText = [
        "position:fixed", "right:12px", "bottom:12px", "z-index:40",
        "padding:6px 12px", "color:#fff", "background:#212c46",
        "border:1px solid #8698b3", "border-radius:6px",
        "font:14px/1.4 system-ui,sans-serif", "cursor:pointer",
    ].join(";");

    const keyNames = { ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", KeyJ: "j", Space: " " };
    const manualKeys = new Set([
        "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
        "KeyA", "KeyD", "KeyJ", "KeyZ", "Space", "ShiftLeft", "ShiftRight",
    ]);
    const held = new Set();
    const manual = new Set();
    const ignored = new Map();
    let canvas;
    let enabled = false;
    let connected = false;
    let watchdog = null;
    let lastSample = 0;
    let lastScene = "";
    let targetId = null;
    let progress = null;
    let nextAttack = 0;
    let attackRelease = 0;
    let nextJump = 0;
    let jumpRelease = 0;

    function show(status) {
        const text = "挂机：" + status;
        if (button.textContent !== text) button.textContent = text;
        button.title = "F8 开关独立挂机。方向键走位，J 出招。";
        button.setAttribute("aria-pressed", String(enabled));
        button.style.backgroundColor = enabled ? "#245a43" : "#212c46";
    }

    function acceptsInput() {
        if (!canvas?.isConnected || document.getElementById("cover")?.hidden === false
            || document.getElementById("appbox")?.hidden === false || document.getElementById("typing")) {
            return false;
        }
        const active = document.activeElement;
        return active === canvas || active === button || active === document.body || active === document.documentElement;
    }

    function sendKey(type, code) {
        canvas?.dispatchEvent(new KeyboardEvent(type, {
            code,
            key: keyNames[code],
            bubbles: true,
            cancelable: true,
        }));
    }

    function press(code) {
        if (held.has(code)) return;
        held.add(code);
        sendKey("keydown", code);
    }

    function release(code) {
        if (held.delete(code)) sendKey("keyup", code);
    }

    function releaseInputs() {
        for (const code of held) release(code);
    }

    function move(direction) {
        const code = direction < 0 ? "ArrowLeft" : "ArrowRight";
        for (const arrow of ["ArrowLeft", "ArrowRight"]) {
            if (direction === 0 || arrow !== code) release(arrow);
        }
        if (direction !== 0) press(code);
    }

    function chooseTarget(state, now) {
        let nearest = null;
        let bestCost = Infinity;
        for (const enemy of state.targets) {
            if ((ignored.get(enemy.id) ?? 0) > now) continue;
            const dx = enemy.x - state.x;
            const dy = enemy.y - (state.y - 46);
            const feetGap = enemy.feetY - state.y;
            const reach = state.reach * 0.78 + (enemy.size - 1) * 20;
            const inRange = Math.abs(dx) <= reach && Math.abs(dy) <= enemy.size * 56;
            if (!inRange && (Math.abs(dx) > 3200 || Math.abs(feetGap) > 220)) continue;
            const cost = (Math.abs(dx) + Math.abs(feetGap) * 2) * (enemy.id === targetId ? 0.75 : 1)
                + (inRange ? 0 : 105);
            if (cost >= bestCost) continue;
            bestCost = cost;
            nearest = { id: enemy.id, dx, feetGap, inRange };
        }
        return nearest;
    }

    function clearTarget() {
        targetId = null;
        progress = null;
        releaseInputs();
    }

    function followTarget(state, target, direction, now) {
        release("KeyJ");
        if (!progress || progress.id !== target.id
            || Math.hypot(state.x - progress.x, state.y - progress.y) >= 28) {
            progress = { id: target.id, x: state.x, y: state.y, since: now };
        } else if (now - progress.since >= 1600) {
            ignored.set(target.id, now + 4500);
            clearTarget();
            show("换目标");
            return;
        }

        move(direction);
        const jumpUp = target.feetGap < -44 && Math.abs(target.dx) < 180;
        if (state.canJump && state.onFloor && now >= nextJump && (jumpUp || state.onWall)) {
            press("Space");
            jumpRelease = now + 80;
            nextJump = now + 650;
        }
        show(target.inRange ? "转向" : "接近目标");
    }

    function handleSample(raw) {
        if (!enabled) return;
        const now = performance.now();
        lastSample = now;
        if (!acceptsInput() || manual.size > 0) {
            clearTarget();
            show("暂停");
            return;
        }

        const state = JSON.parse(raw);
        const inactive = {
            waiting: "等待进入地图",
            native: "请先停用游戏内自动练功或寻路",
            paused: "暂停",
            binding: "普攻需绑定 J",
        };
        if (state.status !== "ready" || !(state.reach > 0) || !state.facing) {
            clearTarget();
            show(inactive[state.status] ?? "等待角色数据");
            return;
        }
        if (state.scene !== lastScene) {
            clearTarget();
            ignored.clear();
            lastScene = state.scene;
        }
        for (const [id, until] of ignored) {
            if (now >= until) ignored.delete(id);
        }
        if (now >= attackRelease) release("KeyJ");
        if (now >= jumpRelease) release("Space");

        const target = chooseTarget(state, now);
        if (!target) {
            clearTarget();
            show("等目标");
            return;
        }
        targetId = target.id;

        const direction = Math.sign(target.dx);
        if (target.inRange && Math.abs(target.dx) >= 8 && direction === Math.sign(state.facing)) {
            move(0);
            release("Space");
            progress = null;
            if (!state.busy && now >= nextAttack) {
                press("KeyJ");
                attackRelease = now + 75;
                nextAttack = now + 210;
            }
            show("攻击");
            return;
        }

        if (target.inRange && state.busy) {
            releaseInputs();
            progress = null;
            show("等转向");
            return;
        }
        const step = Math.abs(target.dx) >= 8 ? direction : -Math.sign(state.facing);
        followTarget(state, target, step, now);
    }

    const bridge = {
        get enabled() { return enabled; },
        connected() {
            connected = true;
            if (enabled) show("等待角色数据");
        },
        sample(raw) {
            // Send input after Godot returns from the current physics callback.
            queueMicrotask(() => {
                try {
                    handleSample(raw);
                } catch {
                    clearTarget();
                    show("角色数据不可用");
                }
            });
        },
    };
    window[bridgeName] = bridge;

    function attachObserver() {
        const factory = window.Godot;
        if (typeof factory !== "function") return;

        window.Godot = async function (...args) {
            const module = await Reflect.apply(factory, this, args);
            const start = module.callMain;
            if (typeof start !== "function" || typeof module.copyToFS !== "function") return module;

            module.callMain = function (args) {
                const packIndex = args.indexOf("--main-pack");
                if (packIndex >= 0 && args[packIndex + 1] === "game.pck") {
                    try {
                        const encode = (text) => new TextEncoder().encode(text);
                        module.copyToFS(observerFile, encode(observer));
                        module.copyToFS("override.cfg", encode(
                            '[autoload]\nAutoLinguObserver="*res://' + observerFile + '"\n'
                        ));
                    } catch {
                        // The main game can still start if the observer cannot be added.
                    }
                }
                return Reflect.apply(start, this, arguments);
            };
            return module;
        };
    }

    function onEngineLoaded(event) {
        if (event.target.tagName !== "SCRIPT" || !event.target.src
            || new URL(event.target.src).pathname !== "/game.js") return;
        document.removeEventListener("load", onEngineLoaded, true);
        attachObserver();
    }

    if (typeof window.Godot === "function") attachObserver();
    else document.addEventListener("load", onEngineLoaded, true);

    function stop() {
        enabled = false;
        clearInterval(watchdog);
        watchdog = null;
        clearTarget();
        ignored.clear();
        show("关");
    }

    function toggle() {
        if (enabled) {
            stop();
            return;
        }
        if (!acceptsInput()) return;
        enabled = true;
        nextAttack = 0;
        nextJump = 0;
        lastSample = performance.now();
        canvas.focus({ preventScroll: true });
        show(connected ? "等待角色数据" : "未连接游戏");
        watchdog = setInterval(() => {
            if (performance.now() - lastSample <= 400) return;
            clearTarget();
            show(connected ? "等待角色数据" : "未连接游戏");
        }, 200);
    }

    button.addEventListener("click", toggle);
    window.addEventListener("keydown", (event) => {
        if (!event.isTrusted) return;
        if (manualKeys.has(event.code)) {
            manual.add(event.code);
            releaseInputs();
            return;
        }
        if (event.code !== "F8" || event.isComposing || event.altKey
            || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (!enabled && !acceptsInput()) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) toggle();
    }, true);
    window.addEventListener("keyup", (event) => {
        if (event.isTrusted) manual.delete(event.code);
    }, true);
    window.addEventListener("blur", () => {
        manual.clear();
        releaseInputs();
    });
    document.addEventListener("visibilitychange", releaseInputs);
    window.addEventListener("pagehide", stop);

    function mount() {
        canvas = document.querySelector("canvas#canvas");
        if (!canvas) return;
        show("关");
        document.body.append(button);
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", mount, { once: true });
    } else {
        mount();
    }
})();
