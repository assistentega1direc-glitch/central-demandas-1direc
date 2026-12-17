// Transcrição de áudio (Whisper) e leitura de texto em imagens (Tesseract)
// Tudo roda no próprio navegador: nada é enviado para serviços pagos.
"use strict";
(function () {
  const celular = /Android|iPhone|iPad/i.test(navigator.userAgent);
  // No computador usa um modelo maior (melhor em português); no celular, um mais leve
  const MODELO = celular ? "Xenova/whisper-base" : "Xenova/whisper-small";
  let asrPromessa = null;

  async function carregarAsr(progresso) {
    if (!asrPromessa) {
      asrPromessa = (async () => {
        const { pipeline } = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3");
        const arquivos = {};
        return pipeline("automatic-speech-recognition", MODELO, {
          progress_callback: (p) => {
            if (p.status === "progress" && p.total) {
              arquivos[p.file] = [p.loaded, p.total];
              const [l, t] = Object.values(arquivos).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
              progresso(`Baixando o tradutor (só na 1ª vez)… ${Math.round((l / t) * 100)}%`);
            }
          },
        });
      })().catch((e) => { asrPromessa = null; throw e; });
    }
    return asrPromessa;
  }

  async function decodificar(url) {
    const buf = await (await fetch(url)).arrayBuffer();
    const ctx = new AudioContext({ sampleRate: 16000 });
    try {
      const audio = await ctx.decodeAudioData(buf);
      if (audio.numberOfChannels === 1) return audio.getChannelData(0);
      const a = audio.getChannelData(0), b = audio.getChannelData(1), mono = new Float32Array(a.length);
      for (let i = 0; i < a.length; i++) mono[i] = (a[i] + b[i]) / 2;
      return mono;
    } finally { ctx.close(); }
  }

  window.transcreverAudio = async function (url, progresso) {
    progresso("Preparando…");
    const asr = await carregarAsr(progresso);
    progresso("Lendo o áudio…");
    const som = await decodificar(url);
    progresso(`Transcrevendo ${Math.round(som.length / 16000)}s de áudio… (pode levar alguns minutos)`);
    const saida = await asr(som, { language: "portuguese", task: "transcribe", chunk_length_s: 30, stride_length_s: 5 });
    return (saida.text || "").trim();
  };

  let tesseractPromessa = null;
  function carregarTesseract() {
    if (!tesseractPromessa) {
      tesseractPromessa = new Promise((ok, erro) => {
        const s = document.createElement("script");
        s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
        s.onload = () => ok(window.Tesseract);
        s.onerror = () => { tesseractPromessa = null; erro(new Error("Não foi possível carregar o leitor de imagens")); };
        document.head.append(s);
      });
    }
    return tesseractPromessa;
  }

  window.lerImagem = async function (url, progresso) {
    progresso("Preparando…");
    const T = await carregarTesseract();
    const r = await T.recognize(url, "por", {
      logger: (m) => { if (m.progress != null) progresso(`${m.status === "recognizing text" ? "Lendo o texto" : "Carregando"}… ${Math.round(m.progress * 100)}%`); },
    });
    return (r.data.text || "").replace(/\n{3,}/g, "\n\n").trim();
  };
})();
