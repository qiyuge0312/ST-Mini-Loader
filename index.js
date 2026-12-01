(function() {
    "use strict";

    var STORAGE_KEY = "st_mini_loader_v7_cfg";
    var cfg = { enabled: true, hideOriginal: true, previewChars: 140 };
    try {
        var s = localStorage.getItem(STORAGE_KEY);
        if (s) {
            cfg = Object.assign({}, cfg, JSON.parse(s));
        }
    } catch (e) {}

    function saveCfg() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
        } catch (e) {}
    }

    var isGenerating = false;
    var genStartTime = 0;
    var currentText = "";
    var currentCharCount = 0;
    var knownMesIds = new Set();
    var activeTargetNode = null;
    var pollTimer = null;
    var animFrameId = null;

    var pipCanvas = null;
    var pipCtx = null;
    var pipVideo = null;
    var pipStream = null;
    var docPipWin = null;

    // 核心净水器：彻底剥离角色卡状态栏/前端美化里的 <script>、<style>、HTML标签及残留JS代码，只留纯剧情正文
    function cleanStoryText(rawStr) {
        if (!rawStr || typeof rawStr !== "string") {
            return "";
        }
        var s = rawStr;
        // 1. 移除完整的 <script>...</script> 和 <style>...</style> 块
        s = s.replace(/<script[\s\S]*?<\/script>/gi, "");
        s = s.replace(/<style[\s\S]*?<\/style>/gi, "");
        // 2. 移除流式生成途中尚未闭合的 <script... 或 <style... 尾巴
        s = s.replace(/<script[\s\S]*$/gi, "");
        s = s.replace(/<style[\s\S]*$/gi, "");
        // 3. 移除代码块里的 html/js 前端代码 (如 ```html ... ```)
        s = s.replace(/```(?:html|javascript|js|css)[\s\S]*?```/gi, "");
        s = s.replace(/```(?:html|javascript|js|css)[\s\S]*$/gi, "");
        // 4. 移除所有普通 HTML 标签
        s = s.replace(/<\/?[a-zA-Z][^>]*>/g, "");
        // 5. 移除暴露在外的常见前端 DOM 操作代码行（防止正则替换掉 <script> 标签后裸露的 JS 代码）
        s = s.replace(/^.*(?:document\.getElementById|document\.querySelector|window\.addEventListener|parsed\.base\.|innerText\s*=|innerHTML\s*=|const\s+\w+\s*=|let\s+\w+\s*=|var\s+\w+\s*=|function\s*\().*$/gm, "");
        // 6. 压缩多余空白
        s = s.replace(/\s+/g, " ").trim();
        return s;
    }

    // 从 DOM 节点中提取干净正文（物理剔除 script/style/美化容器节点）
    function extractCleanTextFromNode(mesTextNode) {
        if (!mesTextNode) {
            return "";
        }
        try {
            var clone = mesTextNode.cloneNode(true);
            var junk = clone.querySelectorAll("script, style, noscript, iframe, svg, canvas, code, pre");
            for (var i = 0; i < junk.length; i++) {
                junk[i].remove();
            }
            var raw = clone.innerText || clone.textContent || "";
            return cleanStoryText(raw);
        } catch (e) {
            return cleanStoryText(mesTextNode.innerText || "");
        }
    }

    function snapshotExistingMessages() {
        knownMesIds.clear();
        var nodes = document.querySelectorAll("#chat .mes");
        for (var i = 0; i < nodes.length; i++) {
            var id = nodes[i].getAttribute("mesid");
            if (id !== null) {
                knownMesIds.add(id);
            }
        }
    }

    function restoreHiddenMessages() {
        var els = document.querySelectorAll(".st-ml-hidden-target");
        for (var i = 0; i < els.length; i++) {
            els[i].classList.remove("st-ml-hidden-target");
        }
        activeTargetNode = null;
    }

    function findNewGeneratingMessage() {
        var nodes = document.querySelectorAll("#chat .mes");
        if (!nodes.length) {
            return null;
        }
        var last = nodes[nodes.length - 1];
        if (last.getAttribute("is_user") === "true") {
            return null;
        }
        var lastId = last.getAttribute("mesid");
        if (lastId !== null && !knownMesIds.has(lastId)) {
            return last;
        }
        return null;
    }

    function drawPipCanvas() {
        if (!pipCtx || !pipCanvas) {
            return;
        }
        var w = pipCanvas.width;
        var h = pipCanvas.height;
        var grad = pipCtx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, "#141726");
        grad.addColorStop(1, "#1e2238");
        pipCtx.fillStyle = grad;
        pipCtx.fillRect(0, 0, w, h);

        pipCtx.strokeStyle = isGenerating ? "#7c5cff" : "#43b581";
        pipCtx.lineWidth = 4;
        pipCtx.strokeRect(2, 2, w - 4, h - 4);

        pipCtx.fillStyle = isGenerating ? "#a58bff" : "#43b581";
        pipCtx.font = "bold 22px sans-serif";
        pipCtx.fillText(isGenerating ? "● 酒馆正在生成回复..." : "✔ 回复生成完毕 (待命)", 20, 40);

        var elapsed = isGenerating ? ((Date.now() - genStartTime) / 1000).toFixed(1) : "0.0";
        pipCtx.fillStyle = "#b9c0d4";
        pipCtx.font = "18px sans-serif";
        pipCtx.fillText("字数: " + currentCharCount + " 字   |   耗时: " + elapsed + " 秒", 20, 74);

        pipCtx.strokeStyle = "rgba(255,255,255,0.12)";
        pipCtx.lineWidth = 1;
        pipCtx.beginPath();
        pipCtx.moveTo(20, 90);
        pipCtx.lineTo(w - 20, 90);
        pipCtx.stroke();

        var clean = currentText ? currentText.slice(-110) : "";
        var preview = clean || (isGenerating ? "正在等待模型吐出正文..." : "切到微信/抖音也能实时看进度");

        pipCtx.fillStyle = "#f0f2f8";
        pipCtx.font = "20px sans-serif";
        var maxWidth = w - 40;
        var lineHeight = 30;
        var line = "";
        var y = 128;

        for (var i = 0; i < preview.length; i++) {
            var testLine = line + preview[i];
            if (pipCtx.measureText(testLine).width > maxWidth) {
                pipCtx.fillText(line, 20, y);
                line = preview[i];
                y += lineHeight;
                if (y > h - 22) {
                    break;
                }
            } else {
                line = testLine;
            }
        }
        if (line && y <= h - 22) {
            pipCtx.fillText(line, 20, y);
        }
    }

    function ensurePipMedia() {
        if (pipCanvas && pipVideo) {
            return;
        }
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
        pipVideo.loop = true;
        pipVideo.setAttribute("playsinline", "true");
        pipVideo.setAttribute("webkit-playsinline", "true");
        pipVideo.setAttribute("muted", "true");
        pipVideo.disablePictureInPicture = false;
        pipVideo.style.cssText = "position:fixed;bottom:0;right:0;width:240px;height:135px;opacity:0.005;pointer-events:none;z-index:-1;";
        document.body.appendChild(pipVideo);

        drawPipCanvas();

        try {
            pipStream = pipCanvas.captureStream ? pipCanvas.captureStream(15) : (pipCanvas.mozCaptureStream ? pipCanvas.mozCaptureStream(15) : null);
            if (pipStream) {
                var tracks = pipStream.getAudioTracks();
                for (var i = 0; i < tracks.length; i++) {
                    pipStream.removeTrack(tracks[i]);
                    tracks[i].stop();
                }
                pipVideo.srcObject = pipStream;
            }
        } catch (e) {}

        pipVideo.addEventListener("leavepictureinpicture", function() {
            updatePipButtonState(false);
        });
        pipVideo.addEventListener("webkitpresentationmodechanged", function() {
            updatePipButtonState(pipVideo.webkitPresentationMode === "picture-in-picture");
        });
    }

    function warmUpVideoSync() {
        try {
            ensurePipMedia();
            drawPipCanvas();
            if (pipVideo && pipVideo.paused) {
                var p = pipVideo.play();
                if (p && p.catch) {
                    p.catch(function() {});
                }
            }
        } catch (e) {}
    }

    function updatePipButtonState(active) {
        var btn = document.getElementById("st-ml-pip-trigger");
        if (btn) {
            btn.textContent = active ? "📺 跨屏:已开" : "📺 跨屏v2";
            btn.classList.toggle("st-ml-pip-on", active);
        }
    }

    function syncAllToggleControls() {
        var toggleBtn = document.getElementById("st-ml-fab-toggle");
        if (toggleBtn) {
            toggleBtn.textContent = cfg.enabled ? "✨ 预览:开" : "🚫 预览:关";
            toggleBtn.classList.toggle("st-ml-off", !cfg.enabled);
        }
        var cbEnable = document.getElementById("st-ml-cfg-enable");
        if (cbEnable) {
            cbEnable.checked = Boolean(cfg.enabled);
        }
        var cbHide = document.getElementById("st-ml-cfg-hide");
        if (cbHide) {
            cbHide.checked = Boolean(cfg.hideOriginal);
        }
        var numChars = document.getElementById("st-ml-cfg-chars");
        if (numChars) {
            numChars.value = cfg.previewChars || 140;
        }
    }

    function showAndroidGuideModal() {
        var m = document.getElementById("st-ml-pip-modal");
        if (m) {
            m.style.display = "flex";
            return;
        }
        m = document.createElement("div");
        m.id = "st-ml-pip-modal";
        m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;";

        var card = document.createElement("div");
        card.style.cssText = "background:#181b2e;border:1px solid #7c5cff;border-radius:14px;max-width:340px;width:100%;padding:16px;color:#fff;font-family:sans-serif;box-shadow:0 12px 32px rgba(0,0,0,0.6);";

        var title = document.createElement("div");
        title.style.cssText = "font-weight:bold;font-size:15px;color:#a58bff;margin-bottom:8px;";
        title.textContent = "📺 安卓跨屏画中画启动器";

        var desc = document.createElement("div");
        desc.style.cssText = "font-size:12px;color:#b9c0d4;line-height:1.5;margin-bottom:10px;";
        desc.textContent = "您的浏览器拦截了自动画中画弹窗。请点击下方视频画面右下角的「画中画/全屏」按钮后切后台，或直接开启页内悬浮窗：";

        var slot = document.createElement("div");
        slot.id = "st-ml-video-slot";
        slot.style.cssText = "width:100%;border-radius:8px;overflow:hidden;background:#000;margin-bottom:12px;border:1px solid rgba(255,255,255,0.15);";

        var btnRow = document.createElement("div");
        btnRow.style.cssText = "display:flex;gap:8px;justify-content:flex-end;";

        var btnInPage = document.createElement("button");
        btnInPage.type = "button";
        btnInPage.style.cssText = "flex:1;background:#7c5cff;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:13px;font-weight:bold;cursor:pointer;";
        btnInPage.textContent = "开启页内悬浮窗";

        var btnClose = document.createElement("button");
        btnClose.type = "button";
        btnClose.style.cssText = "background:rgba(255,255,255,0.12);color:#fff;border:none;border-radius:8px;padding:8px 14px;font-size:13px;cursor:pointer;";
        btnClose.textContent = "关闭";

        btnRow.appendChild(btnInPage);
        btnRow.appendChild(btnClose);
        card.appendChild(title);
        card.appendChild(desc);
        card.appendChild(slot);
        card.appendChild(btnRow);
        m.appendChild(card);
        document.body.appendChild(m);

        if (pipVideo) {
            pipVideo.style.cssText = "width:100%;height:auto;display:block;opacity:1;position:static;pointer-events:auto;";
            pipVideo.controls = true;
            slot.appendChild(pipVideo);
            pipVideo.play().catch(function() {});
        }

        btnInPage.addEventListener("click", function() {
            m.style.display = "none";
            var box = document.getElementById("st-mini-loader-box");
            if (box) {
                box.classList.add("st-ml-visible");
            }
            updateBoxUI();
        });

        btnClose.addEventListener("click", function() {
            m.style.display = "none";
        });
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

        if (pipVideo && typeof pipVideo.requestPictureInPicture === "function") {
            try {
                if (pipVideo.paused) {
                    await pipVideo.play();
                }
                await pipVideo.requestPictureInPicture();
                updatePipButtonState(true);
                return;
            } catch (err) {}
        }

        if (pipVideo && typeof pipVideo.webkitSetPresentationMode === "function") {
            try {
                if (pipVideo.paused) {
                    await pipVideo.play();
                }
                pipVideo.webkitSetPresentationMode("picture-in-picture");
                updatePipButtonState(true);
                return;
            } catch (err) {}
        }

        if ("documentPictureInPicture" in window) {
            try {
                docPipWin = await window.documentPictureInPicture.requestWindow({ width: 340, height: 190 });
                var st = docPipWin.document.createElement("style");
                st.textContent = "body{margin:0;background:#141726;color:#fff;font-family:sans-serif;padding:12px;overflow:hidden;}.t{color:#a58bff;font-weight:bold;font-size:14px;margin-bottom:6px;}.m{color:#b9c0d4;font-size:12px;margin-bottom:8px;}.c{font-size:13px;line-height:1.45;color:#f0f2f8;word-break:break-all;}";
                docPipWin.document.head.appendChild(st);

                var dt = docPipWin.document.createElement("div");
                dt.className = "t";
                dt.id = "dp-t";
                dt.textContent = "● 酒馆跨屏监控中";

                var dm = docPipWin.document.createElement("div");
                dm.className = "m";
                dm.id = "dp-m";
                dm.textContent = "字数: 0 | 耗时: 0.0s";

                var dc = docPipWin.document.createElement("div");
                dc.className = "c";
                dc.id = "dp-c";
                dc.textContent = "切到其他窗口也能实时看进度...";

                docPipWin.document.body.appendChild(dt);
                docPipWin.document.body.appendChild(dm);
                docPipWin.document.body.appendChild(dc);

                docPipWin.addEventListener("pagehide", function() {
                    docPipWin = null;
                    updatePipButtonState(false);
                });
                updatePipButtonState(true);
                return;
            } catch (err) {}
        }

        showAndroidGuideModal();
    }

    function updateBoxUI() {
        drawPipCanvas();
        var statusEl = document.getElementById("st-ml-status-text");
        var metaEl = document.getElementById("st-ml-meta-text");
        var bodyEl = document.getElementById("st-ml-body-text");
        var dotEl = document.getElementById("st-ml-dot");
        var elapsed = isGenerating ? ((Date.now() - genStartTime) / 1000).toFixed(1) : "0.0";

        if (statusEl) {
            statusEl.textContent = isGenerating ? "正在流式生成..." : "生成已完成";
        }
        if (dotEl) {
            dotEl.className = isGenerating ? "st-ml-dot st-ml-dot-active" : "st-ml-dot st-ml-dot-done";
        }
        if (metaEl) {
            metaEl.textContent = currentCharCount + " 字 · " + elapsed + "s";
        }
        if (bodyEl) {
            var clean = currentText ? currentText.slice(-cfg.previewChars) : "";
            bodyEl.textContent = clean || (isGenerating ? "等待模型返回正文字符..." : "暂无生成任务");
        }

        if (docPipWin && !docPipWin.closed && docPipWin.document) {
            var t = docPipWin.document.getElementById("dp-t");
            var m = docPipWin.document.getElementById("dp-m");
            var c = docPipWin.document.getElementById("dp-c");
            if (t) {
                t.textContent = isGenerating ? "● 酒馆正在生成回复..." : "✔ 回复生成完毕";
                t.style.color = isGenerating ? "#a58bff" : "#43b581";
            }
            if (m) {
                m.textContent = "字数: " + currentCharCount + " 字 | 耗时: " + elapsed + " 秒";
            }
            if (c) {
                c.textContent = currentText ? currentText.slice(-120) : (isGenerating ? "正在等待模型吐出正文..." : "已就绪");
            }
        }
    }

    function pollStreamingDom() {
        if (!isGenerating || !cfg.enabled) {
            return;
        }
        if (!activeTargetNode) {
            var cand = findNewGeneratingMessage();
            if (cand) {
                activeTargetNode = cand;
                if (cfg.hideOriginal) {
                    activeTargetNode.classList.add("st-ml-hidden-target");
                }
            }
        }
        if (activeTargetNode) {
            var mesText = activeTargetNode.querySelector(".mes_text");
            if (mesText) {
                var cleanDomText = extractCleanTextFromNode(mesText);
                if (cleanDomText.length > 0) {
                    currentText = cleanDomText;
                    currentCharCount = cleanDomText.length;
                }
            }
        }
        updateBoxUI();
    }

    function onGenerationStart() {
        if (!cfg.enabled) {
            return;
        }
        isGenerating = true;
        genStartTime = Date.now();
        currentText = "";
        currentCharCount = 0;
        activeTargetNode = null;
        snapshotExistingMessages();

        var box = document.getElementById("st-mini-loader-box");
        if (box) {
            box.classList.add("st-ml-visible");
        }
        updateBoxUI();

        if (pollTimer) {
            clearInterval(pollTimer);
        }
        pollTimer = setInterval(pollStreamingDom, 180);

        if (animFrameId) {
            cancelAnimationFrame(animFrameId);
        }
        var loop = function() {
            if (isGenerating) {
                drawPipCanvas();
                animFrameId = requestAnimationFrame(loop);
            }
        };
        animFrameId = requestAnimationFrame(loop);
    }

    function onStreamToken(tk) {
        if (!cfg.enabled) {
            return;
        }
        if (!isGenerating) {
            onGenerationStart();
        }
        if (typeof tk === "string" && tk.length > 0) {
            var cleaned = cleanStoryText(tk);
            if (cleaned.length > 0) {
                currentText = cleaned;
                currentCharCount = cleaned.length;
            }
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
        setTimeout(function() {
            if (!isGenerating) {
                var box = document.getElementById("st-mini-loader-box");
                if (box) {
                    box.classList.remove("st-ml-visible");
                }
            }
        }, 1800);
    }

    function makeDraggable(el, handle) {
        var sx = 0, sy = 0, il = 0, it = 0, drag = false;
        handle.addEventListener("pointerdown", function(e) {
            if (e.target.tagName === "BUTTON") {
                return;
            }
            drag = true;
            var r = el.getBoundingClientRect();
            sx = e.clientX;
            sy = e.clientY;
            il = r.left;
            it = r.top;
            el.style.right = "auto";
            el.style.bottom = "auto";
            el.style.left = il + "px";
            el.style.top = it + "px";
            handle.setPointerCapture(e.pointerId);
        });
        handle.addEventListener("pointermove", function(e) {
            if (!drag) {
                return;
            }
            el.style.left = Math.max(6, Math.min(window.innerWidth - el.offsetWidth - 6, il + e.clientX - sx)) + "px";
            el.style.top = Math.max(6, Math.min(window.innerHeight - el.offsetHeight - 6, it + e.clientY - sy)) + "px";
        });
        handle.addEventListener("pointerup", function() {
            drag = false;
        });
    }

    function buildExtensionSettingsPanel() {
        if (document.getElementById("st-ml-settings-drawer")) {
            return;
        }
        var container = document.getElementById("extensions_settings") || document.getElementById("extensions_settings2");
        if (!container) {
            return;
        }
        var wrap = document.createElement("div");
        wrap.id = "st-ml-settings-drawer";
        wrap.className = "inline-drawer";

        var html = "";
        html += "<div class='inline-drawer-toggle inline-drawer-header'><b>✨ 生成内容悬浮小窗 V7 (跨屏+不抢音乐)</b><div class='inline-drawer-icon fa-solid fa-circle-chevron-down down'></div></div>";
        html += "<div class='inline-drawer-content' style='padding:10px;display:flex;flex-direction:column;gap:10px;'>";
        html += "<label class='checkbox_label' style='display:flex;align-items:center;gap:8px;'><input type='checkbox' id='st-ml-cfg-enable' " + (cfg.enabled ? "checked" : "") + "/><span>启用网页内流式生成悬浮小窗</span></label>";
        html += "<label class='checkbox_label' style='display:flex;align-items:center;gap:8px;'><input type='checkbox' id='st-ml-cfg-hide' " + (cfg.hideOriginal ? "checked" : "") + "/><span>生成时隐藏原聊天正在吐字的楼层（防闪烁跳动，生成完自动恢复）</span></label>";
        html += "<div style='display:flex;align-items:center;justify-content:space-between;gap:8px;'><span>小窗实时预览末尾字数：</span><input type='number' id='st-ml-cfg-chars' class='text_pole' style='width:90px;' min='40' max='500' value='" + (cfg.previewChars || 140) + "'/></div>";
        html += "<div style='display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;'>";
        html += "<button id='st-ml-cfg-test-box' class='menu_button' type='button' style='flex:1;'>👁️ 预览页内小窗</button>";
        html += "<button id='st-ml-cfg-test-pip' class='menu_button' type='button' style='flex:1;'>📺 启动跨屏画中画</button>";
        html += "<button id='st-ml-cfg-reset-pos' class='menu_button' type='button' style='flex:1;'>🔄 重置小窗位置</button>";
        html += "</div>";
        html += "<small style='opacity:0.75;line-height:1.4;'>提示：右上角自带「✨ 预览:开 | 📺 跨屏v2」快捷胶囊；已内置前端代码过滤器，自动屏蔽状态栏 JS/HTML 代码。</small>";
        html += "</div>";

        wrap.innerHTML = html;
        container.appendChild(wrap);

        document.getElementById("st-ml-cfg-enable").addEventListener("change", function(e) {
            cfg.enabled = e.target.checked;
            saveCfg();
            syncAllToggleControls();
            if (!cfg.enabled) {
                restoreHiddenMessages();
                var b = document.getElementById("st-mini-loader-box");
                if (b) {
                    b.classList.remove("st-ml-visible");
                }
            }
        });
        document.getElementById("st-ml-cfg-hide").addEventListener("change", function(e) {
            cfg.hideOriginal = e.target.checked;
            saveCfg();
            if (!cfg.hideOriginal) {
                restoreHiddenMessages();
            }
        });
        document.getElementById("st-ml-cfg-chars").addEventListener("change", function(e) {
            var v = parseInt(e.target.value, 10);
            cfg.previewChars = (v >= 40 && v <= 500) ? v : 140;
            saveCfg();
            updateBoxUI();
        });
        document.getElementById("st-ml-cfg-test-box").addEventListener("click", function() {
            var b = document.getElementById("st-mini-loader-box");
            if (b) {
                b.classList.toggle("st-ml-visible");
                updateBoxUI();
            }
        });
        var pipTestBtn = document.getElementById("st-ml-cfg-test-pip");
        pipTestBtn.addEventListener("pointerdown", warmUpVideoSync, { passive: true });
        pipTestBtn.addEventListener("touchstart", warmUpVideoSync, { passive: true });
        pipTestBtn.addEventListener("click", function(e) {
            e.preventDefault();
            toggleCrossScreenPip();
        });
        document.getElementById("st-ml-cfg-reset-pos").addEventListener("click", function() {
            var b = document.getElementById("st-mini-loader-box");
            if (b) {
                b.style.left = "auto";
                b.style.top = "auto";
                b.style.right = "18px";
                b.style.bottom = "80px";
                b.classList.add("st-ml-visible");
            }
        });
    }

    function buildUI() {
        if (!document.getElementById("st-ml-fab-wrap")) {
            var fabWrap = document.createElement("div");
            fabWrap.id = "st-ml-fab-wrap";
            fabWrap.innerHTML = "<button id='st-ml-fab-toggle' type='button'>" + (cfg.enabled ? "✨ 预览:开" : "🚫 预览:关") + "</button><button id='st-ml-pip-trigger' type='button'>📺 跨屏v2</button>";
            document.body.appendChild(fabWrap);

            var toggleBtn = document.getElementById("st-ml-fab-toggle");
            var pipBtn = document.getElementById("st-ml-pip-trigger");
            toggleBtn.addEventListener("click", function() {
                cfg.enabled = !cfg.enabled;
                saveCfg();
                syncAllToggleControls();
                if (!cfg.enabled) {
                    restoreHiddenMessages();
                    var b = document.getElementById("st-mini-loader-box");
                    if (b) {
                        b.classList.remove("st-ml-visible");
                    }
                }
            });
            pipBtn.addEventListener("pointerdown", warmUpVideoSync, { passive: true });
            pipBtn.addEventListener("touchstart", warmUpVideoSync, { passive: true });
            pipBtn.addEventListener("click", function(e) {
                e.preventDefault();
                e.stopPropagation();
                toggleCrossScreenPip();
            });
        }

        if (!document.getElementById("st-mini-loader-box")) {
            var box = document.createElement("div");
            box.id = "st-mini-loader-box";
            box.innerHTML = "<div class='st-ml-header' id='st-ml-drag-handle'><div class='st-ml-title-wrap'><span id='st-ml-dot' class='st-ml-dot st-ml-dot-done'></span><span id='st-ml-status-text'>准备就绪</span></div><div class='st-ml-actions'><span id='st-ml-meta-text'>0 字 · 0.0s</span><button id='st-ml-box-close' type='button'>✕</button></div></div><div class='st-ml-body' id='st-ml-body-text'>等待生成开始...</div>";
            document.body.appendChild(box);
            document.getElementById("st-ml-box-close").addEventListener("click", function() {
                restoreHiddenMessages();
                box.classList.remove("st-ml-visible");
            });
            makeDraggable(box, document.getElementById("st-ml-drag-handle"));
        }

        buildExtensionSettingsPanel();
        setTimeout(buildExtensionSettingsPanel, 1500);
    }

    function init() {
        buildUI();
        snapshotExistingMessages();
        var ctx = (window.SillyTavern && typeof window.SillyTavern.getContext === "function") ? window.SillyTavern.getContext() : null;
        var evSource = (ctx && ctx.eventSource) ? ctx.eventSource : window.eventSource;
        var evTypes = (ctx && ctx.event_types) ? ctx.event_types : window.event_types;

        if (evSource && evTypes) {
            if (evTypes.GENERATION_STARTED) {
                evSource.on(evTypes.GENERATION_STARTED, onGenerationStart);
            }
            if (evTypes.STREAM_TOKEN_RECEIVED) {
                evSource.on(evTypes.STREAM_TOKEN_RECEIVED, onStreamToken);
            }
            if (evTypes.GENERATION_ENDED) {
                evSource.on(evTypes.GENERATION_ENDED, onGenerationEnd);
            }
            if (evTypes.GENERATION_STOPPED) {
                evSource.on(evTypes.GENERATION_STOPPED, onGenerationEnd);
            }
            if (evTypes.CHAT_CHANGED) {
                evSource.on(evTypes.CHAT_CHANGED, function() {
                    onGenerationEnd();
                    snapshotExistingMessages();
                });
            }
        }

        document.addEventListener("click", function(e) {
            if (e.target.closest("#send_but, .mes_regenerate, #option_regenerate") && cfg.enabled && !isGenerating) {
                snapshotExistingMessages();
            }
        }, true);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
