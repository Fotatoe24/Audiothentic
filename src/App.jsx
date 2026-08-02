import { useState, useEffect, useRef } from "react";
import { Mic, Square, Upload, Sparkles, ShieldCheck, ShieldAlert, X } from "lucide-react";

const STORAGE_KEY = "audiothentic-state-v1";
const MAX_HISTORY = 12;

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function formatTime(totalSeconds) {
  const m = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const s = (totalSeconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

export default function Audiothentic() {
  const [loaded, setLoaded] = useState(false);
  const [apiUrl, setApiUrl] = useState("");
  const [demoMode, setDemoMode] = useState(false);
  const [audioURL, setAudioURL] = useState(null);
  const [audioBlob, setAudioBlob] = useState(null);
  const [clipLabel, setClipLabel] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [result, setResult] = useState(null);
  const [resultWasDemo, setResultWasDemo] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);

  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const canvasRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const rafRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await window.storage.get(STORAGE_KEY, false);
        if (res && res.value) {
          const parsed = JSON.parse(res.value);
          if (parsed.apiUrl) setApiUrl(parsed.apiUrl);
          if (parsed.history) setHistory(parsed.history);
          if (typeof parsed.demoMode === "boolean") setDemoMode(parsed.demoMode);
        }
      } catch (e) {
        // nothing saved yet
      }
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    (async () => {
      try {
        await window.storage.set(STORAGE_KEY, JSON.stringify({ apiUrl, history, demoMode }), false);
      } catch (e) {
        console.error("Failed to save Audiothentic state:", e);
      }
    })();
  }, [apiUrl, history, demoMode, loaded]);

  useEffect(() => {
    if (isRecording) {
      drawLiveWaveform();
    }
  }, [isRecording]);

  function resetForNewClip(blob, url, label) {
    setAudioBlob(blob);
    setAudioURL(url);
    setClipLabel(label || "");
    setResult(null);
    setError("");
  }

  function clearClip() {
    if (audioURL) {
      URL.revokeObjectURL(audioURL);
    }
    setAudioBlob(null);
    setAudioURL(null);
    setClipLabel("");
    setResult(null);
    setError("");
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        resetForNewClip(blob, URL.createObjectURL(blob), `Recording — ${new Date().toLocaleTimeString()}`);
        stream.getTracks().forEach((t) => t.stop());
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecSeconds(0);
      timerRef.current = setInterval(() => setRecSeconds((s) => s + 1), 1000);

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      const audioCtx = new AudioContextClass();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      analyserRef.current = analyser;
    } catch (e) {
      setError("Microphone access failed: " + e.message);
    }
  }

  function drawLiveWaveform() {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext("2d");
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const barCount = 48;

    function draw() {
      rafRef.current = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArray);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const step = Math.max(1, Math.floor(bufferLength / barCount));
      const barWidth = w / barCount;
      for (let i = 0; i < barCount; i++) {
        const v = dataArray[i * step] / 255;
        const barH = Math.max(3, v * h);
        ctx.fillStyle = "#4ee6c4";
        ctx.fillRect(i * barWidth + 1, h - barH, barWidth - 2, barH);
      }
    }
    draw();
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    if (timerRef.current) clearInterval(timerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function loadFile(file) {
    if (!file) return;
    resetForNewClip(file, URL.createObjectURL(file), file.name);
  }

  function handleUpload(e) {
    loadFile(e.target.files && e.target.files[0]);
    e.target.value = "";
  }

  function handleDragOver(e) {
    e.preventDefault();
    setIsDragging(true);
  }

  function handleDragLeave(e) {
    e.preventDefault();
    setIsDragging(false);
  }

  function handleDrop(e) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) loadFile(file);
  }

  async function analyze() {
    if (!audioBlob) {
      setError("Record or upload a clip first.");
      return;
    }
    if (!demoMode && !apiUrl) {
      setError("Enter your backend API URL first, or switch on Demo Mode.");
      return;
    }
    setLoading(true);
    setError("");
    setResult(null);

    if (demoMode) {
      // Simulated result so the interface can be tested end-to-end without
      // a deployed backend. Clearly labeled as simulated in the UI.
      await new Promise((r) => setTimeout(r, 1100 + Math.random() * 700));
      const fakeProb = Math.random();
      const prediction = fakeProb > 0.5 ? "fake" : "real";
      const confidence = prediction === "fake" ? fakeProb : 1 - fakeProb;
      const data = {
        prediction,
        confidence,
        probabilities: { real: 1 - fakeProb, fake: fakeProb },
      };
      setResult(data);
      setResultWasDemo(true);
      setHistory((prev) =>
        [
          { id: uid(), prediction: data.prediction, confidence: data.confidence, at: Date.now(), demo: true },
          ...prev,
        ].slice(0, MAX_HISTORY)
      );
      setLoading(false);
      return;
    }

    try {
      const form = new FormData();
      form.append("file", audioBlob, "clip.webm");
      const base = apiUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/predict`, { method: "POST", body: form });
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = await res.json();
      setResult(data);
      setResultWasDemo(false);
      setHistory((prev) => [
        { id: uid(), prediction: data.prediction, confidence: data.confidence, at: Date.now(), demo: false },
        ...prev,
      ].slice(0, MAX_HISTORY));
    } catch (e) {
      setError(`Couldn't reach the backend: ${e.message}. Check the API URL and that it's awake.`);
    } finally {
      setLoading(false);
    }
  }

  const isFake = result && result.prediction.toLowerCase() === "fake";
  const isReal = result && result.prediction.toLowerCase() === "real";

  return (
    <div className="au-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;700&display=swap');

        .au-root {
          --bg: #0a0f14;
          --surface: #121a22;
          --surface-2: #182029;
          --border: #253340;
          --text: #dfe8ef;
          --text-dim: #8194a3;
          --signal: #4ee6c4;
          --signal-dim: rgba(78,230,196,0.14);
          --mismatch: #ef6461;
          --mismatch-dim: rgba(239,100,97,0.14);

          font-family: 'Inter', -apple-system, sans-serif;
          background: var(--bg);
          color: var(--text);
          min-height: 100%;
          border-radius: 14px;
          overflow: hidden;
        }
        .au-root * { box-sizing: border-box; }
        .au-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; }

        /* ---------- Hero ---------- */
        .au-hero {
          position: relative;
          padding: 34px 32px 28px;
          background:
            radial-gradient(circle at 12% 15%, rgba(78,230,196,0.10), transparent 55%),
            linear-gradient(180deg, var(--surface), var(--bg));
          border-bottom: 1px solid var(--border);
        }
        .au-hero-inner { display: flex; align-items: center; gap: 18px; max-width: 1040px; margin: 0 auto; flex-wrap: wrap; }
        .au-wave { display: flex; align-items: flex-end; gap: 3px; height: 34px; flex-shrink: 0; }
        .au-wave i {
          display: block; width: 4px; border-radius: 3px; background: var(--signal);
          animation: au-idle 1.2s ease-in-out infinite;
        }
        .au-wave i:nth-child(1) { height: 40%; animation-delay: 0s; }
        .au-wave i:nth-child(2) { height: 80%; animation-delay: 0.15s; }
        .au-wave i:nth-child(3) { height: 55%; animation-delay: 0.3s; }
        .au-wave i:nth-child(4) { height: 95%; animation-delay: 0.45s; }
        .au-wave i:nth-child(5) { height: 65%; animation-delay: 0.6s; }
        @keyframes au-idle { 0%, 100% { transform: scaleY(0.55); } 50% { transform: scaleY(1); } }
        @media (prefers-reduced-motion: reduce) { .au-wave i, .au-analyzing-wave i { animation: none; } }

        .au-title { font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: 26px; letter-spacing: 0.02em; }
        .au-subtitle { font-size: 13px; color: var(--text-dim); margin-top: 4px; }

        /* horizontal step tracker replacing the old stacked step boxes */
        .au-tracker { max-width: 1040px; margin: 24px auto 0; display: flex; }
        .au-tstep { flex: 1; display: flex; align-items: center; gap: 10px; padding: 4px 16px 4px 0; position: relative; }
        .au-tstep:not(:last-child)::after {
          content: ''; position: absolute; right: 6px; top: 50%; width: 20px; height: 1px; background: var(--border);
        }
        .au-tnum {
          width: 24px; height: 24px; border-radius: 50%; background: var(--signal-dim); color: var(--signal);
          font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700;
          display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .au-tlabel { font-size: 11.5px; color: var(--text-dim); line-height: 1.3; }
        @media (max-width: 760px) {
          .au-tracker { flex-direction: column; gap: 12px; }
          .au-tstep:not(:last-child)::after { display: none; }
        }

        /* ---------- Two-column shell ---------- */
        .au-shell {
          max-width: 1040px; margin: 0 auto; padding: 26px 32px 44px;
          display: grid; grid-template-columns: 1fr 300px; gap: 20px; align-items: start;
        }
        @media (max-width: 860px) {
          .au-shell { grid-template-columns: 1fr; padding: 22px 20px 36px; }
        }

        .au-card { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 22px; }
        .au-card + .au-card { margin-top: 18px; }
        .au-card-title {
          font-family: 'Space Grotesk', sans-serif; font-size: 14.5px; font-weight: 700;
          margin-bottom: 4px; display: flex; align-items: center; gap: 8px;
        }
        .au-card-desc { font-size: 12.5px; color: var(--text-dim); margin-bottom: 14px; }

        .au-sidebar { position: sticky; top: 20px; }
        @media (max-width: 860px) { .au-sidebar { position: static; } }

        .au-toggle-wrap { display: flex; align-items: center; gap: 8px; flex-shrink: 0; margin-bottom: 12px; }
        .au-toggle-label { font-size: 11.5px; color: var(--text-dim); white-space: nowrap; }
        .au-toggle {
          width: 38px; height: 22px; border-radius: 20px; background: var(--surface-2); border: 1px solid var(--border);
          position: relative; cursor: pointer; transition: background .15s, border-color .15s; flex-shrink: 0;
        }
        .au-toggle.on { background: var(--signal-dim); border-color: var(--signal); }
        .au-toggle:focus-visible { outline: 2px solid var(--signal); outline-offset: 2px; }
        .au-toggle-knob {
          position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%;
          background: var(--text-dim); transition: transform .15s, background .15s;
        }
        .au-toggle.on .au-toggle-knob { transform: translateX(16px); background: var(--signal); }

        .au-input {
          width: 100%; padding: 10px 12px; border-radius: 8px; font-size: 13.5px;
          background: var(--bg); border: 1px solid var(--border); color: var(--text); font-family: inherit;
        }
        .au-input:focus-visible, .au-input:focus { outline: 2px solid var(--signal); outline-offset: 1px; }
        .au-input:disabled { opacity: 0.45; cursor: not-allowed; }

        .au-record-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
        .au-btn {
          display: inline-flex; align-items: center; gap: 8px; padding: 11px 20px; border-radius: 10px;
          font-size: 13.5px; font-weight: 600; border: 1px solid var(--border); background: var(--surface-2);
          color: var(--text); cursor: pointer; transition: border-color .15s, opacity .15s;
        }
        .au-btn:hover { border-color: var(--signal); }
        .au-btn:focus-visible { outline: 2px solid var(--signal); outline-offset: 2px; }
        .au-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .au-btn.primary { background: var(--signal); color: #05201b; border-color: var(--signal); }
        .au-btn.primary:hover { opacity: 0.92; }
        .au-btn.rec { background: var(--mismatch); color: #2a0805; border-color: var(--mismatch); }

        .au-canvas-wrap { flex: 1; min-width: 160px; height: 46px; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
        input[type="file"] { display: none; }

        .au-dropbox {
          border: 1.5px dashed var(--border); border-radius: 16px; padding: 40px 24px;
          display: flex; flex-direction: column; align-items: center; gap: 14px;
          text-align: center; transition: border-color .15s, background .15s;
        }
        .au-dropbox.dragging { border-color: var(--signal); background: var(--signal-dim); }

        .au-dropbox-clickable { display: flex; flex-direction: column; align-items: center; gap: 10px; cursor: pointer; }
        .au-dropbox-icon {
          width: 40px; height: 40px; border-radius: 10px; background: var(--surface-2); border: 1px solid var(--border);
          display: flex; align-items: center; justify-content: center; color: var(--text);
        }
        .au-dropbox-title { font-size: 14px; font-weight: 600; color: var(--text); }
        .au-dropbox-sub { font-size: 12px; color: var(--text-dim); }

        .au-divider { display: flex; align-items: center; gap: 10px; width: 100%; max-width: 220px; }
        .au-divider::before, .au-divider::after { content: ''; flex: 1; height: 1px; background: var(--border); }
        .au-divider span {
          font-size: 11px; color: var(--text-dim); background: var(--surface-2); border: 1px solid var(--border);
          border-radius: 20px; padding: 3px 12px;
        }

        .au-record-btn {
          display: inline-flex; align-items: center; gap: 8px; padding: 11px 22px; border-radius: 10px;
          font-size: 13.5px; font-weight: 600; border: 1px solid var(--border); background: var(--bg);
          color: var(--text); cursor: pointer; transition: border-color .15s, opacity .15s;
        }
        .au-record-btn:hover { border-color: var(--signal); }

        .au-recording-active { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; justify-content: center; width: 100%; }

        .au-clip-label {
          font-size: 12px; color: var(--text-dim); margin-top: 10px;
          display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
        }
        .au-clip-label b { color: var(--text); font-weight: 600; }
        .au-clear-btn {
          display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 20px;
          font-size: 11px; font-weight: 600; border: 1px solid var(--border); background: transparent;
          color: var(--text-dim); cursor: pointer; transition: border-color .15s, color .15s;
        }
        .au-clear-btn:hover { border-color: var(--mismatch); color: var(--mismatch); }
        .au-clear-btn:disabled { opacity: 0.4; cursor: not-allowed; }

        .au-player-row {
          margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border);
          display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
        }

        .au-error { margin-top: 12px; font-size: 12.5px; color: var(--mismatch); }

        .au-analyzing {
          margin-top: 16px; display: flex; align-items: center; gap: 12px; font-size: 12.5px; color: var(--text-dim);
        }
        .au-analyzing-wave { display: flex; align-items: flex-end; gap: 3px; height: 18px; }
        .au-analyzing-wave i {
          display: block; width: 3px; border-radius: 2px; background: var(--signal);
          animation: au-idle 0.8s ease-in-out infinite;
        }
        .au-analyzing-wave i:nth-child(1) { height: 40%; animation-delay: 0s; }
        .au-analyzing-wave i:nth-child(2) { height: 90%; animation-delay: 0.1s; }
        .au-analyzing-wave i:nth-child(3) { height: 60%; animation-delay: 0.2s; }
        .au-analyzing-wave i:nth-child(4) { height: 100%; animation-delay: 0.3s; }

        .au-verdict {
          margin-top: 22px; padding: 28px; border-radius: 14px; text-align: center;
          border: 1px solid var(--border);
          animation: au-reveal 0.35s ease-out;
        }
        @keyframes au-reveal {
          from { opacity: 0; transform: translateY(6px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .au-verdict.real { background: var(--signal-dim); border-color: var(--signal); }
        .au-verdict.fake { background: var(--mismatch-dim); border-color: var(--mismatch); }
        .au-verdict-icon { margin-bottom: 10px; }
        .au-verdict-demo-tag {
          display: inline-block; margin-bottom: 12px; padding: 3px 10px; border-radius: 20px;
          font-size: 10.5px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
          background: rgba(244,184,96,0.15); color: #f4b860; border: 1px solid #f4b860;
        }
        .au-verdict-label {
          font-family: 'Space Grotesk', sans-serif; font-size: 30px; font-weight: 700; letter-spacing: 0.02em;
        }
        .au-verdict.real .au-verdict-label { color: var(--signal); }
        .au-verdict.fake .au-verdict-label { color: var(--mismatch); }
        .au-verdict-sub { font-size: 13px; color: var(--text-dim); margin-top: 6px; }

        .au-probs { margin: 18px auto 0; max-width: 340px; display: flex; flex-direction: column; gap: 10px; }
        .au-prob-row { display: flex; align-items: center; gap: 10px; font-size: 12.5px; }
        .au-prob-label { width: 46px; text-align: left; text-transform: capitalize; color: var(--text-dim); }
        .au-prob-track { flex: 1; height: 8px; border-radius: 6px; background: var(--bg); overflow: hidden; }
        .au-prob-fill { height: 100%; border-radius: 6px; transition: width 0.5s ease-out; }
        .au-prob-fill.real { background: var(--signal); }
        .au-prob-fill.fake { background: var(--mismatch); }
        .au-prob-value { width: 46px; text-align: right; font-family: 'JetBrains Mono', monospace; }

        .au-history-row {
          display: flex; align-items: center; gap: 8px;
          padding: 10px 4px; border-bottom: 1px solid var(--border); font-size: 12.5px;
        }
        .au-history-row:last-child { border-bottom: none; }
        .au-history-badge { padding: 3px 10px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; }
        .au-history-badge.real { background: var(--signal-dim); color: var(--signal); }
        .au-history-badge.fake { background: var(--mismatch-dim); color: var(--mismatch); }
        .au-history-time { color: var(--text-dim); margin-left: auto; }
        .au-empty { text-align: center; padding: 20px; color: var(--text-dim); font-size: 12.5px; }
      `}</style>

      <div className="au-hero">
        <div className="au-hero-inner">
          <span className="au-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
          <div>
            <div className="au-title">AUDIOTHENTIC</div>
            <div className="au-subtitle">AI vs. Human Voice Detector — CNN Model (with emotion features)</div>
          </div>
        </div>

        <div className="au-tracker">
          <div className="au-tstep">
            <div className="au-tnum">1</div>
            <div className="au-tlabel">Record or upload a voice clip</div>
          </div>
          <div className="au-tstep">
            <div className="au-tnum">2</div>
            <div className="au-tlabel">MFCC feature extraction, same as training</div>
          </div>
          <div className="au-tstep">
            <div className="au-tnum">3</div>
            <div className="au-tlabel">CNN model returns a verdict + confidence</div>
          </div>
        </div>
      </div>

      <div className="au-shell">
        <div className="au-main-col">
          <div className="au-card">
            <div className="au-card-title"><Mic size={16} /> Record or upload a clip</div>
            <div className="au-card-desc">
              Your audio is sent to the backend, run through the same MFCC feature extraction pipeline as training, and classified as real or AI-generated.
            </div>

            <div
              className={`au-dropbox ${isDragging ? "dragging" : ""}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <label htmlFor="au-upload" className="au-dropbox-clickable">
                <div className="au-dropbox-icon">
                  <Upload size={20} />
                </div>
                <div className="au-dropbox-title">Click to upload, or drag and drop</div>
                <div className="au-dropbox-sub">.wav audio files</div>
              </label>
              <input id="au-upload" type="file" accept="audio/*,.wav" onChange={handleUpload} />

              <div className="au-divider"><span>or</span></div>

              {!isRecording ? (
                <button className="au-record-btn" onClick={startRecording}>
                  <Mic size={15} /> Record audio
                </button>
              ) : (
                <div className="au-recording-active">
                  <button className="au-btn rec" onClick={stopRecording}>
                    <Square size={15} /> Stop ({formatTime(recSeconds)})
                  </button>
                  <div className="au-canvas-wrap">
                    <canvas ref={canvasRef} width={600} height={46} style={{ width: "100%", height: "100%" }} />
                  </div>
                </div>
              )}
            </div>

            {clipLabel && (
              <div className="au-clip-label">
                Loaded: <b>{clipLabel}</b>
                <button className="au-clear-btn" onClick={clearClip} disabled={loading} aria-label="Clear clip">
                  <X size={12} /> Clear
                </button>
              </div>
            )}

            {audioURL && (
              <div className="au-player-row">
                <audio controls src={audioURL} style={{ height: 36 }} />
                <button className="au-btn primary" onClick={analyze} disabled={loading}>
                  <Sparkles size={14} /> {loading ? "Analyzing…" : "Analyze clip"}
                </button>
              </div>
            )}

            {loading && (
              <div className="au-analyzing">
                <span className="au-analyzing-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                {demoMode ? "Simulating analysis…" : "Extracting features and running the model…"}
              </div>
            )}

            {error && <div className="au-error">{error}</div>}

            {result && (
              <div className={`au-verdict ${isFake ? "fake" : "real"}`}>
                {resultWasDemo && <div className="au-verdict-demo-tag">Simulated result</div>}
                <div className="au-verdict-icon">
                  {isFake ? <ShieldAlert size={32} color="#ef6461" /> : <ShieldCheck size={32} color="#4ee6c4" />}
                </div>
                <div className="au-verdict-label">
                  {isFake ? "AI-GENERATED" : "REAL HUMAN VOICE"}
                </div>
                <div className="au-verdict-sub">
                  {(result.confidence * 100).toFixed(1)}% confidence
                </div>
                <div className="au-probs">
                  {Object.entries(result.probabilities).map(([label, p]) => (
                    <div className="au-prob-row" key={label}>
                      <span className="au-prob-label">{label}</span>
                      <div className="au-prob-track">
                        <div
                          className={`au-prob-fill ${label.toLowerCase() === "fake" ? "fake" : "real"}`}
                          style={{ width: `${p * 100}%` }}
                        />
                      </div>
                      <span className="au-prob-value au-mono">{(p * 100).toFixed(1)}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="au-sidebar">
          <div className="au-card">
            <div className="au-card-title"><Sparkles size={16} /> Backend connection</div>
            <div className="au-card-desc">
              {demoMode
                ? "Demo Mode is on — clips are analyzed with simulated results, not your real model."
                : "The URL of your deployed model API. Saved automatically."}
            </div>
            <div className="au-toggle-wrap">
              <span className="au-toggle-label">Demo Mode</span>
              <button
                type="button"
                role="switch"
                aria-checked={demoMode}
                className={`au-toggle ${demoMode ? "on" : ""}`}
                onClick={() => setDemoMode((v) => !v)}
              >
                <span className="au-toggle-knob" />
              </button>
            </div>
            <input
              className="au-input"
              placeholder="https://your-username-audiothentic-backend.hf.space"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              disabled={demoMode}
            />
          </div>

          <div className="au-card">
            <div className="au-card-title">Recent analyses</div>
            {history.length === 0 ? (
              <div className="au-empty">No clips analyzed yet this session.</div>
            ) : (
              history.map((h) => (
                <div className="au-history-row" key={h.id}>
                  <span className={`au-history-badge ${h.prediction.toLowerCase() === "fake" ? "fake" : "real"}`}>
                    {h.prediction}
                  </span>
                  <span className="au-mono">{(h.confidence * 100).toFixed(1)}%</span>
                  {h.demo && <span className="au-toggle-label">simulated</span>}
                  <span className="au-history-time">{new Date(h.at).toLocaleTimeString()}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}