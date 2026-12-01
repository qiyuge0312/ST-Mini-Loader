(function () {
    "use strict";

    const EXT_ID = "st-mini-loader-v6";
    const STORAGE_KEY = "st_mini_loader_v6_cfg";

    const defaultCfg = {
        enabled: true,
        hideOriginal: true,
        autoPipOnHide: true,
        boxWidth: 320,
        previewChars: 140
    };

    let cfg = Object.assign({}, defaultCfg);
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) cfg = Object.assign({}, defaultCfg, JSON.parse(saved));
    } catch (e) {}

    function saveCfg() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)); } catch (e) {}
    }

    let isGenerating = false;
    let genStartTime = 0;
    let currentText = "";
    let currentCharCount = 0;
    let knownMesIds = new Set();
    let activeTargetNode = null;
    let pollTimer = null;

    let pipCanvas = null;
    let pipCtx = null;
    let pipVideo = null;
    let pipStream = null;
    let pipArmed = false;
    let docPipWin = null;
    let animFrameId = null;

    const isAndroid = /Android/i.test(navigator.userAgent);
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const isMobile = isAndroid || isIOS || /Mobile/i.test(navigator.userAgent);

    function snapshotExistingMessages() {
        knownMesIds.clear();
        const nodes = document.querySelectorAll("#chat .mes");
        nodes.forEach(n => {
            const id = n.getAttribute("mesid");
            if (id !== null) knownMesIds.add(id);
        });
    }

    function restoreHiddenMessages() {
        document.querySelectorAll(".st-ml-hidden-target").forEach(el => {
            el.classList.remove("st-ml-hidden-target");
        });
        activeTargetNode = null;
    }

    function findNewGeneratingMessage() {
        const nodes = document.querySelectorAll("#chat .mes");
        if (!nodes.length) return null;
        const last = nodes[nodes.length - 1];
        const lastId = last.getAttribute("mesid");
        const isUser = last.getAttribute("is_user") === "true";
        if (isUser) return null;
        if (lastId !== null && !knownMesIds.has(lastId)) {
            return last;
        }
        if (last.classList.contains("last_mes") && last.querySelector(".mes_text")) {
            return null;
        }
        return null;
    }

    function ensurePipMedia() {
        if (pipCanvas && pipVideo) return;

        pipCanvas = document.createElement("canvas");
        pipCanvas.width = 480;
        pipCanvas.height = 270;
        pipCtx = pipCanvas.getContext("2d");

        pipVideo = document.createElement("video");
        pipVideo.id = "st-ml-pip-video";
        pipVideo.muted = true;
        pipVideo.defaultMuted = true;
        pipVideo.volume = 0;
        pipVideo.playsInline = true;
        pipVideo.setAttribute("playsinline", "true");
        pipVideo.setAttribute("webkit-playsinline", "true");
        pipVideo.setAttribute("muted", "true");
        pipVideo.disablePictureInPicture = false;

        // 安卓 Chrome 要求 video 必须拥有足够大的真实渲染尺寸且不能 visibility:hidden，否则拒绝画中画
        pipVideo.style.cssText = "position:fixed;left:-9999px;top:0;width:320px;height:180px;opacity:0.01;pointer-events:none;z-index:-1;";

        document.body.appendChild(pipVideo);
        drawPipCanvas();

        try {
            pipStream = pipCanvas.captureStream ? pipCanvas.captureStream(15) : (pipCanvas.mozCaptureStream ? pipCanvas.mozCaptureStream(15) : null);
            if (pipStream) {
                pipStream.getAudioTracks().forEach(track => {
                    pipStream.removeTrack(track);
                    track.stop();
                });
                pipVideo.srcObject = pipStream;
            }
        } catch (e) {
            console.warn("[ST-Mini-Loader] captureStream error:", e);
        }

        pipVideo.addEventListener("leavepictureinpicture", () => {
            updatePipButtonState(false);
        });
        pipVideo.addEventListener("webkitpresentationmodechanged", () => {
            const inPip = pipVideo.webkitPresentationMode === "picture-in-picture";
            updatePipButtonState(inPip);
        });
    }

    // 供安卓手指按下瞬间（pointerdown/touchstart）同步预热视频播放状态，防止 click 时丢失用户手势
    function warmUpVideoSync() {
        try {
            ensurePipMedia();
            drawPipCanvas();
            if (pipVideo && pipVideo.paused) {
                const p = pipVideo.play();
                if (p && p.catch) p.catch(() => {});
            }
        } catch (e) {}
    }

    function drawPipCanvas() {
        if (!pipCtx || !pipCanvas) return;
        const w = pipCanvas.width;
        const h = pipCanvas.height;

        const grad = pipCtx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, "#141726");
        grad.addColorStop(1, "#1e2238");
        pipCtx.fillStyle = grad;
        pipCtx.fillRect(0, 0, w, h);

        pipCtx.strokeStyle = isGenerating ? "#7c5cff" : "#43b581";
        pipCtx.lineWidth = 4;
        pipCtx.strokeRect(2, 2, w - 4, h - 4);

        pipCtx.fillStyle = isGenerating ? "#a58bff" : "#43b581";
        pipCtx.font = "bold 22px sans-serif";
        const statusTitle = isGenerating ? "● 酒馆正在生成回复..." : "✔ 回复生成完毕 (待命)";
        pipCtx.fillText(statusTitle, 20, 40);

        const elapsed = isGenerating ? ((Date.now() - genStartTime) / 1000).toFixed(1) : "0.0";
        pipCtx.fillStyle = "#b9c0d4";
        pipCtx.font = "18px sans-serif";
        pipCtx.fillText("字数: " + currentCharCount + " 字   |   耗时: " + elapsed + " 秒", 20, 74);

        pipCtx.strokeStyle = "rgba(255,255,255,0.12)";
        pipCtx.lineWidth = 1;
        pipCtx.beginPath();
        pipCtx.moveTo(20, 90);
        pipCtx.lineTo(w - 20, 90);
        pipCtx.stroke();

        const preview = currentText
            ? currentText.replace(/\s+/g, " ").slice(-110)
            : (isGenerating ? "正在等待模型吐字..." : "开启此小窗后，切到微信/抖音也能实时看进度");

        pipCtx.fillStyle = "#f0f2f8";
        pipCtx.font = "20px sans-serif";
        const maxWidth = w - 40;
        const lineHeight = 30;
        let line = "";
        let y = 128;

        for (let i = 0; i < preview.length; i++) {
            const testLine = line + preview[i];
            if (pipCtx.measureText(testLine).width > maxWidth) {
                pipCtx.fillText(line, 20, y);
                line = preview[i];
                y += lineHeight;
                if (y > h - 22) break;
            } else {
                line = testLine;
            }
        }
        if (line && y <= h - 22) {
            pipCtx.fillText(line, 20, y);
        }
    }

    function updatePipButtonState(active) {
        pipArmed = active;
        const btn = document.getElementById("st-ml-pip-trigger");
        if (!btn) return;
        if (active) {
            btn.textContent = "📺 跨屏:已开";
            btn.classList.add("st-ml-pip-on");
        } else {
            btn.textContent = "📺 跨屏";
            btn.classList.remove("st-ml-pip-on");
        }
    }

    function showToastMsg(msg, duration) {
        let toast = document.getElementById("st-ml-android-toast");
        if (!toast) {
            toast = document.createElement("div");
            toast.id = "st-ml-android-toast";
            toast.style.cssText = "position:fixed;top:56px;right:12px;max-width:300px;background:rgba(20,23,38,0.96);color:#fff;border:1px solid #7c5cff;border-radius:10px;padding:10px 14px;font-size:13px;line-height:1.5;z-index:2147483647;box-shadow:0 8px 24px rgba(0,0,0,0.45);transition:opacity 0.25s;";
            document.body.appendChild(toast);
        }
        toast.innerHTML = msg;
        toast.style.opacity = "1";
        toast.style.display = "block";
        clearTimeout(toast._tid);
        toast._tid = setTimeout(() => {
            toast.style.opacity = "0";
            setTimeout(() => { toast.style.display = "none"; }, 260);
        }, duration || 4500);
    }

    async function toggleCrossScreenPip() {
        ensurePipMedia();
        drawPipCanvas();

        try {
            if (docPipWin && !docPipWin.closed) {
                docPipWin.close();
                docPipWin = null;
                updatePipButtonState(false);
                return;
            }
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
                updatePipButtonState(false);
                return;
            }
            if (pipVideo && pipVideo.webkitPresentationMode === "picture-in-picture") {
                pipVideo.webkitSetPresentationMode("inline");
                updatePipButtonState(false);
                return;
            }
        } catch (e) {}

        // 1. 优先尝试标准 Video 画中画（在用户 click 同步栈内立即触发，解决安卓手势丢失问题）
        if (pipVideo && typeof pipVideo.requestPictureInPicture === "function" && document.pictureInPictureEnabled !== false) {
            try {
                if (pipVideo.paused) {
                    pipVideo.play().catch(() => {});
                }
                await pipVideo.requestPictureInPicture();
                updatePipButtonState(true);
                return;
            } catch (err) {
                // 如果第一次因为视频还没 ready 失败，立即 await play 再试一次
                try {
                    await pipVideo.play();
                    await pipVideo.requestPictureInPicture();
                    updatePipButtonState(true);
                    return;
                } catch (err2) {
                    console.warn("[ST-Mini-Loader] Standard PiP rejected:", err2);
                }
            }
        }

        // 2. iOS Safari 专属画中画
        if (pipVideo && typeof pipVideo.webkitSetPresentationMode === "function") {
            try {
                if (pipVideo.paused) await pipVideo.play();
                pipVideo.webkitSetPresentationMode("picture-in-picture");
                updatePipButtonState(true);
                return;
            } catch (err) {
                console.warn("[ST-Mini-Loader] iOS PiP failed:", err);
            }
        }

        // 3. 桌面端 Chrome/Edge Document Picture-in-Picture
        if (!isMobile && "documentPictureInPicture" in window) {
            try {
                docPipWin = await window.documentPictureInPicture.requestWindow({ width: 340, height: 190 });
                const style = docPipWin.document.createElement("style");
                style.textContent = "body{margin:0;background:#141726;color:#fff;font-family:sans-serif;padding:12px;box-sizing:border-box;overflow:hidden;} .t{color:#a58bff;font-weight:bold;font-size:14px;margin-bottom:6px;} .m{color:#b9c0d4;font-size:12px;margin-bottom:8px;} .c{font-size:13px;line-height:1.45;color:#f0f2f8;word-break:break-all;}";
                docPipWin.document.head.appendChild(style);
                docPipWin.document.body.innerHTML = "<div class='t' id='dp-t'>● 酒馆跨屏监控中</div><div class='m' id='dp-m'>字数: 0 | 耗时: 0.0s</div><div class='c' id='dp-c'>切到其他窗口也能实时看进度...</div>";
                docPipWin.addEventListener("pagehide", () => {
                    docPipWin = null;
                    updatePipButtonState(false);
                });
                updatePipButtonState(true);
                return;
            } catch (err) {
                console.warn("[ST-Mini-Loader] DocPiP failed:", err);
            }
        }

        // 4. 安卓端如果被浏览器阉割了 PiP API（如夸克/UC/微信内）或因非 HTTPS 被拒：
        // 绝不再调用 window.open 新建标签页！而是将页内小窗强制常驻并给出友好提示
        if (isMobile) {
            const box = document.getElementById("st-mini-loader-box");
            if (box) box.classList.add("st-ml-visible");
            updateBoxUI();
            showToastMsg("💡 <b>当前安卓浏览器限制了系统级跨应用画中画</b><br>已为您强制展开<b>页内最高层悬浮窗</b>！<br><span style='color:#b9c0d4;font-size:12px;'>注：安卓需使用 Chrome / Edge / 狐猴浏览器（并在手机设置中允许该浏览器“画中画”权限）即可跨应用悬浮。</span>", 5500);
            return;
        }

        // 5. 仅在电脑端且不支持任何 PiP 时才使用独立小窗
        try {
            docPipWin = window.open("", "ST_Mini_Loader_PiP", "width=340,height=200,menubar=no,toolbar=no,location=no,status=no");
            if (docPipWin) {
                docPipWin.document.write("<html><head><title>酒馆进度监控</title><style>body{margin:0;background:#141726;color:#fff;font-family:sans-serif;padding:12px;} .t{color:#a58bff;font-weight:bold;font-size:14px;margin-bottom:6px;} .m{color:#b9c0d4;font-size:12px;margin-bottom:8px;} .c{font-size:13px;line-height:1.45;}</style></head><body><div class='t' id='dp-t'>● 酒馆跨屏监控中</div><div class='m' id='dp-m'>字数: 0</div><div class='c' id='dp-c'>等待生成...</div></body></html>");
                updatePipButtonState(true);
            }
        } catch (e) {}
    }

    function syncExternalWindows() {
        drawPipCanvas();
        if (docPipWin && !docPipWin.closed && docPipWin.document) {
            const t = docPipWin.document.getElementById("dp-t");
            const m = docPipWin.document.getElementById("dp-m");
            const c = docPipWin.document.getElementById("dp-c");
            const elapsed = isGenerating ? ((Date.now() - genStartTime) / 1000).toFixed(1) : "0.0";
            if (t) {
                t.textContent = isGenerating ? "● 酒馆正在生成回复..." : "✔ 回复生成完毕";
                t.style.color = isGenerating ? "#a58bff" : "#43b581";
            }
            if (m) m.textContent = "字数: " + currentCharCount + " 字 | 耗时: " + elapsed + " 秒";
            if (c) c.textContent = currentText ? currentText.replace(/\s+/g, " ").slice(-120) : (isGenerating ? "正在等待模型吐字..." : "已就绪");
        }
    }

    function updateBoxUI() {
        const box = document.getElementById("st-mini-loader-box");
        if (!box) return;

        const statusEl = document.getElementById("st-ml-status-text");
        const metaEl = document.getElementById("st-ml-meta-text");
        const bodyEl = document.getElementById("st-ml-body-text");
        const dotEl = document.getElementById("st-ml-dot");

        const elapsed = isGenerating ? ((Date.now() - genStartTime) / 1000).toFixed(1) : "0.0";

        if (statusEl) statusEl.textContent = isGenerating ? "正在流式生成..." : "生成已完成";
        if (dotEl) dotEl.className = isGenerating ? "st-ml-dot st-ml-dot-active" : "st-ml-dot st-ml-dot-done";
        if (metaEl) metaEl.textContent = currentCharCount + " 字 · " + elapsed + "s";
        if (bodyEl) {
            const snippet = currentText
                ? currentText.replace(/\s+/g, " ").slice(-cfg.previewChars)
                : (isGenerating ? "等待模型返回第一个字符..." : "暂无生成任务");
            bodyEl.textContent = snippet;
        }
        syncExternalWindows();
    }

    function pollStreamingDom() {
        if (!isGenerating || !cfg.enabled) return;

        if (!activeTargetNode) {
            const candidate = findNewGeneratingMessage();
            if (candidate) {
                activeTargetNode = candidate;
                if (cfg.hideOriginal) {
                    activeTargetNode.classList.add("st-ml-hidden-target");
                }
            }
        }

        if (activeTargetNode) {
            const mesText = activeTargetNode.querySelector(".mes_text");
            if (mesText) {
                const raw = (mesText.innerText || mesText.textContent || "").trim();
                if (raw.length > 0) {
                    currentText = raw;
                    currentCharCount = raw.length;
                }
            }
        }

        updateBoxUI();
    }

    function onGenerationStart() {
        if (!cfg.enabled) return;
        isGenerating = true;
        genStartTime = Date.now();
        currentText = "";
        currentCharCount = 0;
        activeTargetNode = null;

        snapshotExistingMessages();

        const box = document.getElementById("st-mini-loader-box");
        if (box) box.classList.add("st-ml-visible");

        updateBoxUI();

        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(pollStreamingDom, 180);

        if (animFrameId) cancelAnimationFrame(animFrameId);
        const loop = () => {
            if (isGenerating) {
                drawPipCanvas();
                animFrameId = requestAnimationFrame(loop);
            }
        };
        animFrameId = requestAnimationFrame(loop);
    }

    function onStreamToken(tokenText) {
        if (!cfg.enabled) return;
        if (!isGenerating) {
            onGenerationStart();
        }
        if (typeof tokenText === "string" && tokenText.length > 0) {
            if (tokenText.length >= currentText.length) {
                currentText = tokenText;
            } else {
                currentText += tokenText;
            }
            currentCharCount = currentText.length;
        }
        pollStreamingDom();
    }

    function onGenerationEnd() {
        isGenerating = false;
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
        if (animFrameId) {
            cancelAnimationFrame(animFrameId);
            animFrameId = null;
        }

        restoreHiddenMessages();
        updateBoxUI();

        setTimeout(() => {
            if (!isGenerating) {
                const box = document.getElementById("st-mini-loader-box");
                if (box) box.classList.remove("st-ml-visible");
            }
        }, 1800);
    }

    function buildUI() {
        if (document.getElementById("st-ml-fab-wrap")) return;

        const fabWrap = document.createElement("div");
        fabWrap.id = "st-ml-fab-wrap";
        fabWrap.innerHTML = `
            <button id="st-ml-fab-toggle" type="button" title="开关网页内防闪烁悬浮预览">${cfg.enabled ? "✨ 预览:开" : "🚫 预览:关"}</button>
            <button id="st-ml-pip-trigger" type="button" title="开启跨应用画中画小窗（切后台看进度，不抢音乐）">📺 跨屏</button>
        `;
        document.body.appendChild(fabWrap);

        const toggleBtn = document.getElementById("st-ml-fab-toggle");
        const pipBtn = document.getElementById("st-ml-pip-trigger");

        toggleBtn.addEventListener("click", () => {
            cfg.enabled = !cfg.enabled;
            saveCfg();
            toggleBtn.textContent = cfg.enabled ? "✨ 预览:开" : "🚫 预览:关";
            toggleBtn.classList.toggle("st-ml-off", !cfg.enabled);
            if (!cfg.enabled) {
                restoreHiddenMessages();
                const box = document.getElementById("st-mini-loader-box");
                if (box) box.classList.remove("st-ml-visible");
            }
        });

        // 关键修复：在安卓手指刚碰触屏幕（pointerdown/touchstart）瞬间同步预热 video，确保 click 时拥有 100% 原生手势权限
        pipBtn.addEventListener("pointerdown", warmUpVideoSync, { passive: true });
        pipBtn.addEventListener("touchstart", warmUpVideoSync, { passive: true });
        pipBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleCrossScreenPip();
        });

        const box = document.createElement("div");
        box.id = "st-mini-loader-box";
        box.innerHTML = `
            <div class="st-ml-header" id="st-ml-drag-handle">
                <div class="st-ml-title-wrap">
                    <span id="st-ml-dot" class="st-ml-dot st-ml-dot-done"></span>
                    <span id="st-ml-status-text">准备就绪</span>
                </div>
                <div class="st-ml-actions">
                    <span id="st-ml-meta-text">0 字 · 0.0s</span>
                    <button id="st-ml-box-close" type="button" title="临时隐藏此小窗">✕</button>
                </div>
            </div>
            <div class="st-ml-body" id="st-ml-body-text">等待生成开始...</div>
        `;
        document.body.appendChild(box);

        document.getElementById("st-ml-box-close").addEventListener("click", () => {
            restoreHiddenMessages();
            box.classList.remove("st-ml-visible");
        });

        makeDraggable(box, document.getElementById("st-ml-drag-handle"));
    }

    function makeDraggable(el, handle) {
        let startX = 0, startY = 0, initLeft = 0, initTop = 0, dragging = false;
        handle.addEventListener("pointerdown", (e) => {
            if (e.target.tagName === "BUTTON") return;
            dragging = true;
            const rect = el.getBoundingClientRect();
            startX = e.clientX;
            startY = e.clientY;
            initLeft = rect.left;
            initTop = rect.top;
            el.style.right = "auto";
            el.style.bottom = "auto";
            el.style.left = initLeft + "px";
            el.style.top = initTop + "px";
            handle.setPointerCapture(e.pointerId);
        });
        handle.addEventListener("pointermove", (e) => {
            if (!dragging) return;
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            el.style.left = Math.max(6, Math.min(window.innerWidth - el.offsetWidth - 6, initLeft + dx)) + "px";
            el.style.top = Math.max(6, Math.min(window.innerHeight - el.offsetHeight - 6, initTop + dy)) + "px";
        });
        handle.addEventListener("pointerup", () => { dragging = false; });
    }

    function bindTavernEvents() {
        const ctx = (window.SillyTavern && typeof window.SillyTavern.getContext === "function")
            ? window.SillyTavern.getContext()
            : null;

        const evSource = (ctx && ctx.eventSource) ? ctx.eventSource : window.eventSource;
        const evTypes = (ctx && ctx.event_types) ? ctx.event_types : window.event_types;

        if (evSource && evTypes) {
            if (evTypes.GENERATION_STARTED) evSource.on(evTypes.GENERATION_STARTED, onGenerationStart);
            if (evTypes.STREAM_TOKEN_RECEIVED) evSource.on(evTypes.STREAM_TOKEN_RECEIVED, onStreamToken);
            if (evTypes.GENERATION_ENDED) evSource.on(evTypes.GENERATION_ENDED, onGenerationEnd);
            if (evTypes.GENERATION_STOPPED) evSource.on(evTypes.GENERATION_STOPPED, onGenerationEnd);
            if (evTypes.CHAT_CHANGED) evSource.on(evTypes.CHAT_CHANGED, () => {
                onGenerationEnd();
                snapshotExistingMessages();
            });
        }

        document.addEventListener("click", (e) => {
            const target = e.target.closest("#send_but, .mes_regenerate, #option_regenerate");
            if (target && cfg.enabled && !isGenerating) {
                snapshotExistingMessages();
            }
        }, true);
    }

    function init() {
        buildUI();
        snapshotExistingMessages();
        bindTavernEvents();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
