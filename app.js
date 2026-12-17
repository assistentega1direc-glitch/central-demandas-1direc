// Central de Demandas · 1ª DIREC
"use strict";

const sb = supabase.createClient(window.CONFIG.SUPABASE_URL, window.CONFIG.SUPABASE_KEY);

const TIPOS = ["Acesso ao Plurall", "Senha", "AvaliaPotiguar", "Enturmação/SIGEduc", "Nota/situação", "Outro"];
const STATUS = {
  nova: "Nova", em_analise: "Em análise", em_resolucao: "Em resolução",
  aguardando_retorno: "Aguardando retorno", resolvida: "Resolvida",
};
const HORA = 3600 * 1000;

const S = {
  user: null, perfil: null, atendente: null,
  perfis: [], atendentes: [], escolas: [], casos: [],
  aba: null, compartilhado: null, filtro: { status: "abertos", tipo: "", busca: "" },
};

// ---------- utilidades ----------
function el(tag, attrs, ...filhos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else if (k === "value") n.value = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || f === false) continue;
    n.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return n;
}
const $ = (s) => document.querySelector(s);
const fmt = (d) => d ? new Date(d).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit",
}) : "—";
function ha(d) {
  const min = Math.round((Date.now() - new Date(d)) / 60000);
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `há ${h}h` : `há ${Math.round(h / 24)} dias`;
}
function duracao(ms) {
  if (ms == null || isNaN(ms)) return "—";
  const h = ms / HORA;
  return h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1).replace(".", ",")} h` : `${(h / 24).toFixed(1).replace(".", ",")} dias`;
}
const media = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
const nomeAtendente = (id) => (S.atendentes.find((a) => a.id === id) || {}).nome || "";
const badge = (st) => el("span", { class: `badge st-${st}` }, STATUS[st] || st);
const podeAtender = () => ["atendente", "admin"].includes(S.perfil?.papel);
function erro(e) { console.error(e); alert("Algo deu errado: " + (e?.message || e)); }

// Alertas visuais (os mesmos prazos dos avisos automáticos)
function atraso(c) {
  const agora = Date.now();
  if (c.status === "resolvida") return null;
  if (!c.responsavel && agora - new Date(c.criado_em) > 2 * HORA) return "Ninguém assumiu em 2h";
  if (agora - new Date(c.criado_em) > 48 * HORA) return "Aberto há mais de 48h";
  if (agora - new Date(c.atualizado_em) > 24 * HORA) return "Sem atualização há 24h";
  return null;
}

// ---------- início ----------
async function iniciar() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (new URLSearchParams(location.search).get("share")) {
    try { S.compartilhado = await shareLoad(); } catch (e) { /* nada */ }
    history.replaceState(null, "", location.pathname);
  }
  const { data } = await sb.auth.getSession();
  if (data.session) await depoisDoLogin(data.session.user);
  else telaLogin();
}

function telaLogin(msg) {
  const email = el("input", { type: "email", placeholder: "seu e-mail", autocomplete: "username" });
  const senha = el("input", { type: "password", placeholder: "senha", autocomplete: "current-password" });
  const btn = el("button", { class: "prim", type: "submit", style: "width:100%;margin-top:14px" }, "Entrar");
  const form = el("form", {
    class: "card login",
    onsubmit: async (ev) => {
      ev.preventDefault(); btn.disabled = true;
      const { data, error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: senha.value });
      btn.disabled = false;
      if (error) return telaLogin("E-mail ou senha incorretos.");
      await depoisDoLogin(data.user);
    },
  },
    el("h2", { style: "margin-top:0" }, "Central de Demandas"),
    el("p", { class: "sub" }, "1ª DIREC · GA"),
    msg && el("div", { class: "aviso" }, msg),
    S.compartilhado && el("div", { class: "aviso ok" }, "Entre para registrar o que você compartilhou."),
    el("label", {}, "E-mail"), email, el("label", {}, "Senha"), senha, btn);
  $("#app").replaceChildren(form);
}

async function depoisDoLogin(user) {
  S.user = user;
  const [p, ps, at, es] = await Promise.all([
    sb.from("perfis").select("*").eq("id", user.id).maybeSingle(),
    sb.from("perfis").select("*"),
    sb.from("atendentes").select("*").order("nome"),
    sb.from("escolas").select("nome").order("nome"),
  ]);
  if (!p.data) {
    await sb.auth.signOut();
    return telaLogin("Este login ainda não tem perfil no sistema. Fale com a administração.");
  }
  S.perfil = p.data; S.perfis = ps.data || []; S.atendentes = at.data || []; S.escolas = (es.data || []).map((e) => e.nome);

  if (podeAtender()) {
    const meus = S.perfil.papel === "admin" ? S.atendentes : S.atendentes.filter((a) => a.login === user.id);
    const salvo = Number(localStorage.getItem("atendente_" + user.id));
    S.atendente = meus.find((a) => a.id === salvo) || null;
    if (!S.atendente) return escolherPessoa(meus);
  }
  await montar();
}

function escolherPessoa(opcoes) {
  $("#app").replaceChildren(el("div", { class: "card login pessoas" },
    el("h2", { style: "margin-top:0" }, "Quem é você?"),
    el("p", { class: "sub" }, "Escolha seu nome. O app lembra neste aparelho."),
    opcoes.map((a) => el("button", {
      class: "sec",
      onclick: async () => {
        localStorage.setItem("atendente_" + S.user.id, a.id);
        S.atendente = a; await montar();
      },
    }, `${a.nome} · ${a.funcao}`))));
}

// ---------- estrutura ----------
async function montar() {
  const papel = S.perfil.papel;
  S.abas = podeAtender()
    ? [["caixa", "Caixa geral"], ["minhas", "Comigo"], ["tutor", "Por professor tutor"], ["atendente", "Por atendente"], ["novo", "Novo caso"]]
    : [["novo", "Novo caso"], ["meus", papel === "neutro" ? "Casos abertos" : "Meus casos"]];
  if (!S.aba || !S.abas.some((a) => a[0] === S.aba)) S.aba = S.compartilhado ? "novo" : S.abas[0][0];

  const quem = S.atendente ? `${S.atendente.nome} (${S.perfil.nome})` : S.perfil.nome;
  const header = el("header", {},
    el("h1", {}, "Central de Demandas · 1ª DIREC"),
    el("span", { class: "quem" }, quem),
    podeAtender() && el("button", { onclick: () => { localStorage.removeItem("atendente_" + S.user.id); depoisDoLogin(S.user); } }, "Trocar pessoa"),
    podeAtender() && "Notification" in window && Notification.permission === "default" &&
      el("button", { onclick: async () => { await Notification.requestPermission(); montar(); } }, "Ativar avisos"),
    el("button", { onclick: async () => { await sb.auth.signOut(); location.reload(); } }, "Sair"));
  const nav = el("nav", { id: "nav" });
  const main = el("main", { id: "main" });
  $("#app").replaceChildren(header, nav, main);
  await carregarCasos();
  ouvirMudancas();
}

function desenharNav() {
  const novos = S.casos.filter((c) => c.status === "nova").length;
  $("#nav").replaceChildren(...S.abas.map(([id, nome]) => el("button", {
    class: S.aba === id ? "ativa" : "",
    onclick: () => { S.aba = id; desenhar(); },
  }, nome, id === "caixa" && novos ? el("span", { class: "cont" }, novos) : null)));
}

async function carregarCasos() {
  const { data, error } = await sb.from("casos").select("*").order("criado_em", { ascending: false }).limit(2000);
  if (error) return erro(error);
  S.casos = data || [];
  desenhar();
}

let canal = null, recarga = null;
function ouvirMudancas() {
  if (canal) sb.removeChannel(canal);
  canal = sb.channel("casos-mudancas")
    .on("postgres_changes", { event: "*", schema: "public", table: "casos" }, (p) => {
      if (p.eventType === "INSERT" && podeAtender() && "Notification" in window && Notification.permission === "granted") {
        try { new Notification(`Novo caso #${p.new.id}`, { body: `${p.new.tipo} · ${p.new.solicitante_nome}`, icon: "icon-192.png" }); } catch (e) { /* nada */ }
      }
      clearTimeout(recarga); recarga = setTimeout(carregarCasos, 400);
    }).subscribe();
  // atualiza os tempos na tela a cada minuto
  clearInterval(S.relogio); S.relogio = setInterval(() => { if (!document.hidden && S.aba !== "novo") desenhar(); }, 60000);
}

function desenhar() {
  desenharNav();
  const m = $("#main");
  ({ caixa: abaCaixa, minhas: abaComigo, meus: abaMeus, tutor: abaTutor, atendente: abaAtendente, novo: abaNovo })[S.aba](m);
}

// ---------- cartões ----------
function cartao(c) {
  const at = atraso(c);
  return el("div", { class: "card clicavel", onclick: () => abrirCaso(c.id) },
    el("div", { class: "linha" },
      el("span", { class: "titulo" }, `#${c.id} · ${c.tipo}`),
      at && el("span", { class: "atraso" }, "⚠ " + at),
      badge(c.status)),
    el("div", { class: "sub" }, [c.estudante_nome, c.estudante_matricula, c.escola].filter(Boolean).join(" · ") || "Sem estudante informado"),
    el("div", { class: "sub" }, `Aberto por ${c.solicitante_nome} · ${fmt(c.criado_em)} (${ha(c.criado_em)})`,
      c.responsavel ? ` · com ${nomeAtendente(c.responsavel)}` : ""),
    c.status === "nova" && podeAtender() && el("div", { class: "acoes" },
      el("button", { class: "prim", onclick: (ev) => { ev.stopPropagation(); assumir(c.id); } }, "Assumir caso")));
}

function lista(m, casos, vazio) {
  m.append(...(casos.length ? casos.map(cartao) : [el("p", { class: "vazio" }, vazio)]));
}

// ---------- abas ----------
function abaCaixa(m) {
  const f = S.filtro;
  const sel = (valor, opcoes, onchange) => el("select", { onchange }, opcoes.map(([v, t]) => el("option", { value: v, selected: v === valor }, t)));
  const busca = el("input", { placeholder: "Buscar estudante, escola, tutor, nº…", value: f.busca });
  busca.addEventListener("input", () => { f.busca = busca.value; desenharListaCaixa(); });
  m.replaceChildren(
    el("div", { class: "filtros" },
      sel(f.status, [["abertos", "Em aberto"], ["", "Todos os status"], ...Object.entries(STATUS)], (e) => { f.status = e.target.value; desenharListaCaixa(); }),
      sel(f.tipo, [["", "Todos os tipos"], ...TIPOS.map((t) => [t, t])], (e) => { f.tipo = e.target.value; desenharListaCaixa(); }),
      busca),
    el("div", { id: "lista-caixa" }));
  desenharListaCaixa();
}
function desenharListaCaixa() {
  const f = S.filtro, q = f.busca.trim().toLowerCase();
  const casos = S.casos.filter((c) =>
    (f.status === "abertos" ? c.status !== "resolvida" : !f.status || c.status === f.status) &&
    (!f.tipo || c.tipo === f.tipo) &&
    (!q || [c.id, c.estudante_nome, c.estudante_matricula, c.escola, c.solicitante_nome, c.descricao, nomeAtendente(c.responsavel)]
      .join(" ").toLowerCase().includes(q)));
  const alvo = $("#lista-caixa"); alvo.replaceChildren();
  lista(alvo, casos, "Nenhum caso com esses filtros.");
}

function abaComigo(m) {
  m.replaceChildren(el("h3", {}, `Casos com ${S.atendente.nome}`));
  lista(m, S.casos.filter((c) => c.responsavel === S.atendente.id && c.status !== "resolvida"), "Nenhum caso em aberto com você. 🎉");
  const feitos = S.casos.filter((c) => c.responsavel === S.atendente.id && c.status === "resolvida").slice(0, 20);
  if (feitos.length) { m.append(el("h3", {}, "Resolvidos recentemente")); lista(m, feitos, ""); }
}

function abaMeus(m) {
  m.replaceChildren();
  lista(m, S.casos.filter((c) => c.aberto_por === S.user.id), "Você ainda não abriu nenhum caso.");
}

function tabelaCasos(casos, colunaPessoa) {
  return el("table", {},
    el("tr", {}, el("th", {}, "Nº"), el("th", {}, "Tipo"), el("th", {}, "Escola / estudante"), el("th", {}, "Dia e hora"),
      el("th", {}, "Status"), el("th", {}, colunaPessoa)),
    casos.map((c) => el("tr", { class: "clicavel", onclick: () => abrirCaso(c.id) },
      el("td", {}, "#" + c.id), el("td", {}, c.tipo),
      el("td", {}, [c.escola, c.estudante_nome].filter(Boolean).join(" · ") || "—"),
      el("td", {}, fmt(c.criado_em)), el("td", {}, badge(c.status)),
      el("td", {}, colunaPessoa === "Com quem" ? (nomeAtendente(c.responsavel) || "—") : c.solicitante_nome))));
}

function abaTutor(m) {
  const grupos = {};
  for (const c of S.casos) (grupos[c.solicitante_nome] = grupos[c.solicitante_nome] || []).push(c);
  const tutores = S.perfis.filter((p) => p.papel === "tutor").map((p) => p.nome);
  const nomes = [...new Set([...tutores, ...Object.keys(grupos)])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  m.replaceChildren(...nomes.map((n) => {
    const cs = grupos[n] || [];
    return el("div", { class: "card grupo" },
      el("h3", { style: "margin-top:0" }, n),
      el("div", { class: "numeros" },
        el("span", {}, el("b", {}, cs.length), " demandas"),
        el("span", {}, el("b", {}, cs.filter((c) => c.status !== "resolvida").length), " em aberto")),
      cs.length ? tabelaCasos(cs, "Com quem") : el("p", { class: "sub" }, "Nenhuma demanda enviada."));
  }));
}

function abaAtendente(m) {
  m.replaceChildren(...S.atendentes.map((a) => {
    const cs = S.casos.filter((c) => c.responsavel === a.id);
    const resolvidos = cs.filter((c) => c.status === "resolvida");
    const tAssumir = media(cs.filter((c) => c.assumido_em).map((c) => new Date(c.assumido_em) - new Date(c.criado_em)));
    const tResolver = media(resolvidos.map((c) => new Date(c.resolvido_em) - new Date(c.criado_em)));
    return el("div", { class: "card grupo" },
      el("h3", { style: "margin-top:0" }, `${a.nome} · ${a.funcao}`),
      el("div", { class: "numeros" },
        el("span", {}, el("b", {}, cs.length), " assumidos"),
        el("span", {}, el("b", {}, resolvidos.length), " resolvidos"),
        el("span", {}, el("b", {}, cs.length - resolvidos.length), " em aberto"),
        el("span", {}, "tempo médio para assumir: ", el("b", {}, duracao(tAssumir))),
        el("span", {}, "para resolver: ", el("b", {}, duracao(tResolver)))),
      cs.length ? tabelaCasos(cs, "Aberto por") : el("p", { class: "sub" }, "Nenhum caso ainda."));
  }));
}

// ---------- novo caso ----------
function abaNovo(m) {
  const sh = S.compartilhado;
  let escolhido = null;
  let arquivos = sh ? (sh.arquivos || []).map((a) => new File([a.blob], a.name || "arquivo", { type: a.type || a.blob.type })) : [];

  const nome = S.perfil.papel === "neutro" ? el("input", { required: true, placeholder: "Ex.: Maria, coordenadora da E.E. …" }) : null;
  const tipo = el("select", { required: true }, el("option", { value: "" }, "Escolha…"), TIPOS.map((t) => el("option", { value: t }, t)));
  const busca = el("input", { placeholder: "Digite o nome ou a matrícula (mín. 3 letras)", autocomplete: "off" });
  const sugest = el("div");
  const chipEst = el("div");
  const escola = el("input", { list: "lista-escolas", placeholder: "Comece a digitar o nome da escola" });
  const dl = el("datalist", { id: "lista-escolas" }, S.escolas.map((e) => el("option", { value: e })));
  const desc = el("textarea", { placeholder: "O que está acontecendo?" });
  desc.value = sh?.texto || "";
  const inputArq = el("input", { type: "file", multiple: true, accept: "audio/*,image/*,video/*,.opus,.ogg,.pdf" });
  const listaArq = el("div");
  const msg = el("div");
  const enviar = el("button", { class: "prim", type: "submit" }, "Enviar caso");

  function desenharArquivos() {
    listaArq.replaceChildren(...arquivos.map((f, i) => el("span", { class: "chip" }, "📎 " + f.name,
      el("button", { type: "button", onclick: () => { arquivos.splice(i, 1); desenharArquivos(); } }, "×"))));
  }
  inputArq.addEventListener("change", () => { arquivos.push(...inputArq.files); inputArq.value = ""; desenharArquivos(); });
  desenharArquivos();

  function desenharEscolhido() {
    chipEst.replaceChildren(escolhido ? el("span", { class: "chip" },
      [escolhido.nome, escolhido.matricula].filter(Boolean).join(" · "),
      el("button", { type: "button", onclick: () => { escolhido = null; desenharEscolhido(); detectar(); } }, "×")) : "");
  }
  // Lê a descrição e tenta achar o estudante sozinho
  const dica = el("div");
  let td = null;
  function detectar() {
    clearTimeout(td);
    td = setTimeout(async () => {
      if (escolhido || desc.value.trim().length < 8) return dica.replaceChildren();
      const res = await identificarEstudantes(desc.value);
      if (escolhido) return;
      const usar = (e) => { escolhido = e; if (e.escola) escola.value = e.escola; dica.replaceChildren(); desenharEscolhido(); };
      if (res.encontrados.length === 1 && res.encontrados[0].por === "pela matrícula") {
        usar(res.encontrados[0]);
        dica.replaceChildren(el("p", { class: "sub" }, "✨ Estudante e escola preenchidos pela matrícula da mensagem. Confira."));
      } else dica.replaceChildren(caixaSugestao(res, usar) || "");
    }, 700);
  }
  desc.addEventListener("input", detectar);
  if (desc.value) detectar();
  let t = null;
  busca.addEventListener("input", () => {
    clearTimeout(t);
    const q = busca.value.trim();
    if (q.length < 3) return sugest.replaceChildren();
    t = setTimeout(async () => {
      const { data, error } = await sb.rpc("buscar_estudantes", { q });
      if (error) return erro(error);
      sugest.replaceChildren(data.length ? el("div", { class: "sugestoes" }, data.map((e) => el("button", {
        type: "button",
        onclick: () => { escolhido = e; escola.value = e.escola; busca.value = ""; sugest.replaceChildren(); desenharEscolhido(); },
      }, el("b", {}, e.nome), ` · ${e.matricula}`, el("br"), el("small", {}, e.escola)))) :
        el("p", { class: "sub" }, "Não encontrado na base. O que você digitou será salvo assim mesmo."));
    }, 300);
  });

  const form = el("form", {
    class: "card",
    onsubmit: async (ev) => {
      ev.preventDefault(); enviar.disabled = true;
      try {
        const livre = busca.value.trim();
        const solicitante = nome ? nome.value.trim() : (S.atendente ? S.atendente.nome : S.perfil.nome);
        const { data: caso, error } = await sb.from("casos").insert({
          solicitante_nome: solicitante,
          tipo: tipo.value,
          descricao: desc.value.trim() || null,
          estudante_nome: escolhido ? escolhido.nome : (livre && !/^\d+$/.test(livre) ? livre.toUpperCase() : null),
          estudante_matricula: escolhido ? escolhido.matricula : (/^\d+$/.test(livre) ? livre : null),
          escola: escola.value.trim() || null,
        }).select("id").single();
        if (error) throw error;
        await enviarAnexos(caso.id, arquivos);
        if (S.compartilhado) { S.compartilhado = null; shareClear().catch(() => {}); }
        await carregarCasos();
        S.aba = podeAtender() ? "caixa" : "meus"; desenhar();
        aviso(`Caso #${caso.id} enviado! A equipe já está vendo.`);
      } catch (e) { erro(e); enviar.disabled = false; }
    },
  },
    sh && el("div", { class: "aviso ok" }, "Conteúdo recebido do WhatsApp. Confira e complete os campos."),
    nome && [el("label", {}, "Seu nome e função *"), nome],
    el("label", {}, "Tipo de demanda *"), tipo,
    el("label", {}, "Estudante"), busca, sugest, chipEst, dica,
    el("label", {}, "Escola"), escola, dl,
    el("label", {}, "Descrição"),
    el("button", {
      type: "button", class: "sec", style: "margin-bottom:6px",
      onclick: async () => {
        try {
          if (!navigator.clipboard || !navigator.clipboard.readText) throw new Error("sem acesso");
          const txt = (await navigator.clipboard.readText()).trim();
          if (!txt) return alert("Não há texto copiado. No WhatsApp, segure a mensagem e toque em Copiar.");
          desc.value = desc.value.trim() ? desc.value.trim() + "\n\n" + txt : txt;
          desc.dispatchEvent(new Event("input"));
        } catch (e) { alert("O celular não deixou colar automaticamente. Segure dentro da caixa de descrição e toque em Colar."); }
      },
    }, "📋 Colar mensagem copiada do WhatsApp"),
    desc,
    el("label", {}, "Áudios, imagens ou arquivos"), inputArq, listaArq,
    msg, el("div", { class: "acoes" }, enviar));
  m.replaceChildren(form);
}

function aviso(texto) {
  const a = el("div", { class: "aviso ok" }, texto);
  $("#main").prepend(a); setTimeout(() => a.remove(), 6000);
}

async function enviarAnexos(casoId, arquivos) {
  for (const f of arquivos) {
    const nomeSeguro = (f.name || "arquivo").normalize("NFD").replace(/[^\w.\-]+/g, "_");
    const caminho = `${casoId}/${Date.now()}-${nomeSeguro}`;
    const { error } = await sb.storage.from("anexos").upload(caminho, f, { contentType: f.type || undefined });
    if (error) throw error;
    const tipo = /^audio\//.test(f.type) || /\.(opus|ogg|m4a|mp3|aac|wav)$/i.test(f.name) ? "audio"
      : /^image\//.test(f.type) ? "imagem" : "arquivo";
    const r = await sb.from("anexos").insert({ caso_id: casoId, tipo, caminho });
    if (r.error) throw r.error;
  }
}

// ---------- identificar estudante na mensagem ----------
const semAcento = (s) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const CONECTIVOS = new Set(["DA", "DE", "DO", "DAS", "DOS", "E"]);
const NAO_NOME = new Set(["PROFESSOR", "PROFESSORA", "TUTOR", "TUTORA", "ASSISTENTE", "ARTICULADOR", "ARTICULADORA",
  "ESCOLA", "ESTADUAL", "MATRICULA", "AUDIO", "OBS", "CPF", "CODIGO", "PLURALL", "SIGEDUC", "AVALIAPOTIGUAR"]);

function candidatosDeNome(texto) {
  const equipe = new Set([...S.perfis.map((p) => semAcento(p.nome)), ...S.atendentes.map((a) => semAcento(a.nome))]);
  const nomes = [];
  for (let linha of (texto || "").split("\n")) {
    linha = linha.replace(/^\s*\[[^\]]*\]\s*[^:]{0,60}:\s*/, ""); // tira "[17/12, 08:22] Fulano:"
    const tokens = linha.split(/[^A-Za-zÀ-ÿ]+/).filter(Boolean);
    let seq = [];
    const fechar = () => {
      while (seq.length && CONECTIVOS.has(semAcento(seq[seq.length - 1]))) seq.pop();
      const fortes = seq.filter((t) => !CONECTIVOS.has(semAcento(t)));
      if (fortes.length >= 3) nomes.push(seq.join(" "));
      seq = [];
    };
    for (const t of tokens) {
      const T = semAcento(t);
      const maiuscula = /^[A-ZÀ-Ý]/.test(t) && t.length >= 2;
      if (CONECTIVOS.has(T) && seq.length) seq.push(t);
      else if (maiuscula && !NAO_NOME.has(T) && !equipe.has(T)) seq.push(t);
      else fechar();
    }
    fechar();
  }
  return [...new Set(nomes)].sort((a, b) => b.length - a.length).slice(0, 3);
}

// Procura na base: 1º pela matrícula (12 dígitos), depois pelo nome
async function identificarEstudantes(texto) {
  const res = { encontrados: [], foraDaBase: null };
  const matriculas = [...new Set((texto || "").match(/\b\d{12}\b/g) || [])];
  if (matriculas.length) {
    const { data } = await sb.from("estudantes").select("*").in("matricula", matriculas);
    res.encontrados = (data || []).map((e) => ({ ...e, por: "pela matrícula" }));
  }
  const nomes = candidatosDeNome(texto);
  if (!res.encontrados.length) {
    for (const n of nomes) {
      const { data } = await sb.rpc("buscar_estudantes", { q: n });
      const partes = semAcento(n).split(" ").filter((t) => !CONECTIVOS.has(t));
      const bate = (data || []).filter((e) => {
        const tokensEst = new Set(semAcento(e.nome).split(" "));
        return partes.every((p) => tokensEst.has(p));
      });
      if (bate.length) { res.encontrados = bate.map((e) => ({ ...e, por: "pelo nome" })); break; }
    }
  }
  if (!res.encontrados.length && (matriculas.length || nomes.length)) {
    res.foraDaBase = { nome: (nomes[0] || "").toUpperCase(), matricula: matriculas[0] || "", escola: "" };
  }
  return res;
}

// Caixinha de sugestão: mostra quem foi achado e um botão para usar
function caixaSugestao(res, aoEscolher) {
  if (!res.encontrados.length && !res.foraDaBase) return null;
  return el("div", { class: "aviso" },
    res.encontrados.length
      ? [el("b", {}, res.encontrados.length === 1 ? "✨ Estudante identificado na mensagem:" : "✨ Possíveis estudantes na mensagem:"),
        res.encontrados.slice(0, 5).map((e) => el("div", { style: "margin-top:8px" },
          `${e.nome} · ${e.matricula} · ${e.escola} `, el("small", {}, `(achado ${e.por})`), " ",
          el("button", { type: "button", class: "prim", style: "padding:4px 12px;margin-top:4px", onclick: () => aoEscolher(e) }, "Usar este")))]
      : [el("b", {}, "Não achei na base, mas a mensagem tem:"),
        el("div", { style: "margin-top:6px" }, [res.foraDaBase.nome, res.foraDaBase.matricula].filter(Boolean).join(" · "), " ",
          el("button", { type: "button", class: "sec", style: "padding:4px 12px", onclick: () => aoEscolher(res.foraDaBase) }, "Usar assim")),
        el("small", {}, "A escola fica para escolher manualmente.")]);
}

// Busca manual reaproveitável
function buscaEstudante(aoEscolher) {
  const busca = el("input", { placeholder: "Nome ou matrícula (mín. 3 letras)", autocomplete: "off" });
  const sug = el("div"); let t = null;
  busca.addEventListener("input", () => {
    clearTimeout(t); const q = busca.value.trim();
    if (q.length < 3) return sug.replaceChildren();
    t = setTimeout(async () => {
      const { data, error } = await sb.rpc("buscar_estudantes", { q });
      if (error) return erro(error);
      sug.replaceChildren(el("div", { class: "sugestoes" }, (data || []).map((e) => el("button", {
        type: "button", onclick: () => { sug.replaceChildren(); busca.value = ""; aoEscolher(e); },
      }, el("b", {}, e.nome), ` · ${e.matricula}`, el("br"), el("small", {}, e.escola)))));
    }, 300);
  });
  return el("div", {}, busca, sug);
}

// ---------- ações ----------
async function assumir(id) {
  const { data, error } = await sb.rpc("assumir_caso", { p_caso: id, p_atendente: S.atendente.id });
  if (error) return erro(error);
  if (!data) alert("Outra pessoa assumiu este caso antes de você.");
  await carregarCasos();
  if (data) abrirCaso(id);
}

function fecharModal() { $("#modal").style.display = "none"; }
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") fecharModal(); });

async function abrirCaso(id) {
  const [c, h, a] = await Promise.all([
    sb.from("casos").select("*").eq("id", id).single(),
    sb.from("historico").select("*").eq("caso_id", id).order("criado_em"),
    sb.from("anexos").select("*").eq("caso_id", id).order("criado_em"),
  ]);
  if (c.error) return erro(c.error);
  const caso = c.data;
  const souResp = podeAtender() && (caso.responsavel === S.atendente?.id || S.perfil.papel === "admin");

  const anexos = await Promise.all((a.data || []).map(async (x) => {
    const { data } = await sb.storage.from("anexos").createSignedUrl(x.caminho, 3600);
    const url = data?.signedUrl;
    const nomeArq = x.caminho.split("/").pop().replace(/^\d+-/, "");
    return el("div", { class: "anexo" },
      x.tipo === "audio" ? el("audio", { controls: true, src: url, preload: "none" })
        : x.tipo === "imagem" ? el("a", { href: url, target: "_blank" }, el("img", { src: url, alt: nomeArq }))
          : el("a", { href: url, target: "_blank" }, "📎 " + nomeArq),
      x.transcricao && el("div", { class: "transcricao" }, el("b", {}, x.tipo === "audio" ? "Transcrição: " : "Texto da imagem: "), x.transcricao,
        podeAtender() && el("div", {}, el("button", {
          type: "button", class: "sec", style: "margin-top:6px;font-size:12px;padding:4px 10px",
          onclick: async () => {
            if (!confirm("Apagar este texto para tentar de novo?")) return;
            const { error } = await sb.from("anexos").update({ transcricao: null }).eq("id", x.id);
            if (error) return erro(error);
            abrirCaso(x.caso_id);
          },
        }, "🗑 Apagar texto e tentar de novo"))),
      !x.transcricao && podeAtender() && ["audio", "imagem"].includes(x.tipo) && botaoTranscrever(x, url));
  }));

  const texto = el("textarea", { placeholder: souResp ? "Resposta ou anotação (fica no histórico)" : "Complemento ou comentário" });
  const novoStatus = el("select", {},
    el("option", { value: "" }, "Manter status: " + STATUS[caso.status]),
    ["em_resolucao", "aguardando_retorno", "resolvida"].filter((s) => s !== caso.status).map((s) => el("option", { value: s }, STATUS[s])));
  const destino = el("select", {},
    el("option", { value: "" }, "Transferir para…"),
    el("option", { value: "fila" }, "Devolver para a fila geral"),
    S.atendentes.filter((x) => x.id !== caso.responsavel).map((x) => el("option", { value: x.id }, x.nome)));
  const novosArq = el("input", { type: "file", multiple: true, accept: "audio/*,image/*,video/*,.opus,.ogg,.pdf" });

  const rodar = (fn) => async () => { try { await fn(); await carregarCasos(); abrirCaso(id); } catch (e) { erro(e); } };
  const acoes = [];
  if (caso.status === "nova" && podeAtender()) {
    acoes.push(el("button", { class: "prim", onclick: () => { fecharModal(); assumir(id); } }, "Assumir caso"));
  }
  if (souResp) {
    acoes.push(texto, novoStatus, el("div", { class: "acoes" },
      el("button", {
        class: "prim", onclick: rodar(async () => {
          if (!texto.value.trim() && !novoStatus.value) throw new Error("Escreva uma resposta ou escolha um status.");
          const { error } = await sb.rpc("atualizar_caso", {
            p_caso: id, p_atendente: S.atendente.id, p_texto: texto.value.trim() || null, p_novo_status: novoStatus.value || null,
          });
          if (error) throw error;
        }),
      }, "Salvar"),
      destino,
      el("button", {
        class: "sec", onclick: rodar(async () => {
          if (!destino.value) throw new Error("Escolha para quem transferir.");
          const { error } = await sb.rpc("transferir_caso", {
            p_caso: id, p_atendente: S.atendente.id, p_para: destino.value === "fila" ? null : Number(destino.value),
          });
          if (error) throw error;
        }),
      }, "Transferir")));
  } else if (caso.status !== "nova" || !podeAtender()) {
    acoes.push(texto, el("div", { class: "acoes" }, el("button", {
      class: "sec", onclick: rodar(async () => {
        if (!texto.value.trim()) throw new Error("Escreva o comentário.");
        const { error } = await sb.rpc("comentar_caso", { p_caso: id, p_texto: texto.value.trim(), p_atendente: S.atendente?.id ?? null });
        if (error) throw error;
      }),
    }, "Comentar")));
  }
  acoes.push(el("label", {}, "Anexar mais arquivos"), novosArq, el("div", { class: "acoes" }, el("button", {
    class: "sec", onclick: rodar(async () => {
      if (!novosArq.files.length) throw new Error("Escolha um arquivo.");
      await enviarAnexos(id, [...novosArq.files]);
      const { error } = await sb.rpc("comentar_caso", { p_caso: id, p_texto: "Anexou arquivo(s)", p_atendente: S.atendente?.id ?? null });
      if (error) throw error;
    }),
  }, "Enviar arquivos")));

  // Estudante: sugestão automática a partir da mensagem + busca manual
  const secEst = el("div");
  if (podeAtender() || caso.aberto_por === S.user.id) {
    const salvarEst = async (e) => {
      try {
        const { error } = await sb.rpc("definir_estudante", {
          p_caso: id, p_matricula: e.matricula || null, p_nome: e.nome || null,
          p_escola: e.escola || null, p_atendente: S.atendente?.id ?? null,
        });
        if (error) throw error;
        await carregarCasos(); abrirCaso(id);
      } catch (err) { erro(err); }
    };
    const alterar = el("button", {
      class: "sec", type: "button", style: "font-size:12px;padding:4px 10px;margin-top:8px",
      onclick: () => alterar.replaceWith(buscaEstudante(salvarEst)),
    }, caso.estudante_nome ? "✏️ Alterar estudante" : "🔍 Buscar estudante manualmente");
    secEst.append(alterar);
    if (!caso.estudante_matricula && !caso.estudante_nome) {
      const textoTodo = [caso.descricao, ...(a.data || []).map((x) => x.transcricao)].filter(Boolean).join("\n");
      if (textoTodo) identificarEstudantes(textoTodo).then((res) => {
        const cx = caixaSugestao(res, salvarEst); if (cx) secEst.prepend(cx);
      }).catch(() => {});
    }
  }

  $("#modal-conteudo").replaceChildren(el("div", {},
    el("div", { class: "linha" }, el("h2", { class: "titulo", style: "margin:0" }, `#${caso.id} · ${caso.tipo}`), badge(caso.status),
      el("button", { class: "sec", onclick: fecharModal }, "Fechar")),
    atraso(caso) && el("p", { class: "atraso" }, "⚠ " + atraso(caso)),
    el("table", {},
      [["Aberto por", caso.solicitante_nome], ["Estudante", [caso.estudante_nome, caso.estudante_matricula].filter(Boolean).join(" · ") || "—"],
        ["Escola", caso.escola || "—"], ["Responsável", nomeAtendente(caso.responsavel) || "Ninguém ainda"],
        ["Chegou", fmt(caso.criado_em)], ["Assumido", fmt(caso.assumido_em)],
        ["1ª resposta", fmt(caso.primeira_resposta_em)], ["Resolvido", fmt(caso.resolvido_em)]]
        .map(([k, v]) => el("tr", {}, el("th", { style: "width:120px" }, k), el("td", {}, v)))),
    secEst,
    caso.descricao && [el("h3", {}, "Descrição"), el("p", { style: "white-space:pre-wrap" }, caso.descricao)],
    anexos.length ? [el("h3", {}, "Anexos"), anexos] : null,
    el("h3", {}, "Histórico"),
    el("div", { class: "hist" }, (h.data || []).map((x) => el("div", {},
      el("small", {}, `${fmt(x.criado_em)} · ${x.autor_nome || ""}`), el("br"),
      el("b", {}, rotuloAcao(x.acao)), x.texto ? el("div", { style: "white-space:pre-wrap" }, x.texto) : null))),
    el("h3", {}, "Ações"), acoes));
  $("#modal").style.display = "flex";
}

function botaoTranscrever(anexo, url) {
  const ehAudio = anexo.tipo === "audio";
  const status = el("div", { class: "sub" });
  const btn = el("button", {
    class: "sec", type: "button", style: "margin-top:6px",
    onclick: async () => {
      btn.disabled = true;
      try {
        const texto = ehAudio
          ? await window.transcreverAudio(url, (m) => { status.textContent = m; })
          : await window.lerImagem(url, (m) => { status.textContent = m; });
        if (!texto) { status.textContent = ehAudio ? "Não foi possível entender o áudio." : "Não consegui ler um texto confiável nesta imagem (letra de mão, foto tremida ou muito escura não funcionam bem)."; btn.disabled = false; return; }
        const { error } = await sb.from("anexos").update({ transcricao: texto }).eq("id", anexo.id);
        if (error) throw error;
        abrirCaso(anexo.caso_id);
      } catch (e) {
        status.textContent = "Não deu certo: " + (e?.message || e) + ". Tente de novo ou use um computador.";
        btn.disabled = false;
      }
    },
  }, ehAudio ? "🎙️ Transcrever áudio" : "🔎 Ler texto da imagem");
  return el("div", {}, btn, status);
}

function rotuloAcao(a) {
  if (a.startsWith("status: ")) return "Mudou o status para " + (STATUS[a.slice(8)] || a.slice(8));
  return { abriu: "Abriu o caso", assumiu: "Assumiu o caso", respondeu: "Respondeu", transferiu: "Transferiu para", comentou: "Comentou", estudante: "Definiu o estudante" }[a] || a;
}

iniciar().catch(erro);
