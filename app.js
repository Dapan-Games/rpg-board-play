"use strict";

const $ = (selector) => document.querySelector(selector);
const svg = (name) => `<svg aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const CONDITIONS = [
  ["Abalado", "#e7bb69"], ["Agarrado", "#e99968"], ["Alquebrado", "#ad8ac2"],
  ["Amedrontado", "#c895d0"], ["Atordoado", "#e9c866"], ["Caído", "#c6aa87"],
  ["Cego", "#a9a8b8"], ["Confuso", "#e19bc6"], ["Debilitado", "#b58b72"],
  ["Desprevenido", "#dfb578"], ["Enjoado", "#a7bd71"], ["Enredado", "#91b88b"],
  ["Exausto", "#a98e83"], ["Fatigado", "#bda783"], ["Fraco", "#bda88e"],
  ["Imóvel", "#a1b7c7"], ["Inconsciente", "#9d98b4"], ["Indefeso", "#caa394"],
  ["Machucado", "#df8178"], ["Morrendo", "#de655f"], ["Ofuscado", "#e0d38b"],
  ["Paralisado", "#93b8c3"], ["Pasmo", "#d4b481"], ["Sangrando", "#e46868"],
  ["Surdo", "#9dabb8"], ["Surpreendido", "#dfbb82"], ["Vulnerável", "#e0967f"]
];
function newMap(name) {
  return { id: uid(), name, image: null, width: 1600, height: 1000, grid: { enabled: false, size: 70 } };
}
function newSession(name) {
  const map = newMap("Mapa 1");
  return { id: uid(), name, maps: [map], activeMapId: map.id, players: [], initiative: [], activeId: null };
}
function newWorkspace() {
  const session = newSession("Sessão 1");
  return { version: 2, sessions: [session], activeSessionId: session.id };
}
let workspace = newWorkspace();
let state = workspace.sessions[0];
const currentMap = () => state.maps.find((map) => map.id === state.activeMapId);
let db;
let view = { x: 0, y: 0, scale: 1 };
let playerImage = null;
let playerImageRequest = 0;
let editingParticipantId = null;
let saveTimer;
let saveVersion = 0;
let toastTimer;
let initiativeDrag = null;
const viewport = $("#viewport");
const world = $("#world");
const menu = $("#context-menu");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
function notify(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function openStorage() {
  const request = indexedDB.open("entre-mundos", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("mesa");
  return requestResult(request);
}
function scheduleSave() {
  clearTimeout(saveTimer);
  const version = ++saveVersion;
  $("#save-status").textContent = "Salvando...";
  saveTimer = setTimeout(() => {
    if (!db) {
      $("#save-status").textContent = "Não foi possível salvar";
      return;
    }
    try {
      const transaction = db.transaction("mesa", "readwrite");
      transaction.objectStore("mesa").put(workspace, "atual");
      transaction.oncomplete = () => {
        if (version === saveVersion) $("#save-status").innerHTML = '<span class="live-dot"></span> Salvo neste dispositivo';
      };
      transaction.onerror = () => {
        console.error("Erro ao salvar a mesa:", transaction.error);
        $("#save-status").textContent = "Não foi possível salvar";
        notify("Não foi possível salvar a mesa. Verifique o espaço disponível no navegador.");
      };
    } catch (error) {
      console.error("Erro ao salvar a mesa:", error);
      $("#save-status").textContent = "Não foi possível salvar";
      notify("Não foi possível salvar a mesa neste navegador.");
    }
  }, 250);
}
function readImage(file) {
  return new Promise((resolve, reject) => {
    if (!file || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
      reject(new Error("Escolha uma imagem JPG, PNG, WEBP ou GIF."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Não foi possível abrir esta imagem."));
      image.onload = () => resolve({ src: reader.result, width: image.naturalWidth, height: image.naturalHeight });
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function applyView() {
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  $("#zoom-label").textContent = `${Math.round(view.scale * 100)}%`;
}
function fitMap() {
  const rect = viewport.getBoundingClientRect();
  const padding = window.innerWidth <= 700 ? 45 : 90;
  const map = currentMap();
  view.scale = Math.min((rect.width - padding * 2) / map.width, (rect.height - padding * 2) / map.height, 1);
  view.scale = Math.max(0.05, view.scale);
  view.x = (rect.width - map.width * view.scale) / 2;
  view.y = (rect.height - map.height * view.scale) / 2;
  applyView();
}
function zoomAt(factor, clientX, clientY) {
  const rect = viewport.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const scale = Math.max(0.05, Math.min(4, view.scale * factor));
  view.x = x - (x - view.x) * scale / view.scale;
  view.y = y - (y - view.y) * scale / view.scale;
  view.scale = scale;
  applyView();
}
function zoomCenter(factor) {
  const rect = viewport.getBoundingClientRect();
  zoomAt(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
}
function renderMap() {
  const map = currentMap();
  world.style.width = `${map.width}px`;
  world.style.height = `${map.height}px`;
  world.classList.toggle("has-map", Boolean(map.image));
  $("#world-background").style.backgroundImage = map.image ? `url("${map.image}")` : "";
  $("#world-grid").hidden = !map.grid.enabled;
  $("#world-grid").style.backgroundSize = `${map.grid.size}px ${map.grid.size}px`;
  $("#toggle-grid").classList.toggle("active", map.grid.enabled);
  $("#toggle-grid").setAttribute("aria-pressed", String(map.grid.enabled));
  $("#map-title").textContent = map.name;
  $("#session-name").textContent = state.name;
  $("#empty-state").hidden = Boolean(map.image || state.players.some((player) => player.mapId === map.id));
}
function renderPlayers() {
  const layer = $("#tokens-layer");
  layer.replaceChildren();
  const map = currentMap();
  const players = state.players.filter((player) => player.mapId === map.id);
  $("#empty-state").hidden = Boolean(map.image || players.length);
  for (const player of players) {
    const token = document.createElement("div");
    token.className = "token";
    token.dataset.id = player.id;
    token.style.left = `${player.x}px`;
    token.style.top = `${player.y}px`;
    token.tabIndex = 0;
    token.setAttribute("role", "button");
    token.setAttribute("aria-label", `${player.name}. Pressione Enter para editar, ocultar ou gerenciar condições.`);
    const avatar = player.image ? `<img src="${player.image}" alt="">` : player.type === "enemy" ? svg("skull") : `<span class="token-placeholder${player.type === "npc" ? " npc" : ""}">${player.type === "npc" ? "NPC" : escapeHtml(player.name.charAt(0).toUpperCase())}</span>`;
    token.innerHTML = `${avatar}<span class="token-name">${escapeHtml(player.name)}</span>`;
    if (player.conditions.length) {
      const size = 94 + (player.conditions.length - 1) * 24;
      const center = size / 2;
      const rings = player.conditions.map((name, index) => {
        const color = CONDITIONS.find((condition) => condition[0] === name)?.[1] || "#ddd";
        const radius = 43 + index * 12;
        const pathId = `ring-${player.id}-${index}`;
        return `<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="${color}" stroke-width="2"/><path id="${pathId}" d="M ${center - radius} ${center} a ${radius} ${radius} 0 1 1 ${radius * 2} 0 a ${radius} ${radius} 0 1 1 -${radius * 2} 0" fill="none"/><text fill="${color}"><textPath href="#${pathId}" startOffset="50%" text-anchor="middle">${escapeHtml(name.toUpperCase())}</textPath></text>`;
      }).join("");
      token.insertAdjacentHTML("beforeend", `<svg class="condition-rings" style="width:${size}px;height:${size}px" viewBox="0 0 ${size} ${size}" aria-hidden="true">${rings}</svg>`);
    }
    layer.append(token);
  }
}
function avatarFor(item) {
  const player = state.players.find((entry) => entry.id === item.playerId);
  if (player?.image) return `<img src="${player.image}" alt="">`;
  if (item.type === "enemy") return svg("skull");
  if (item.type === "npc") return "NPC";
  return escapeHtml(item.name.charAt(0).toUpperCase());
}
function renderInitiative() {
  const list = $("#initiative-list");
  $("#initiative-count").textContent = state.initiative.length;
  list.replaceChildren();
  if (!state.initiative.length) {
    list.innerHTML = '<span class="initiative-empty">A ordem da história começa aqui.</span>';
    return;
  }
  for (const item of state.initiative) {
    const element = document.createElement("div");
    element.className = `initiative-item${item.id === state.activeId ? " active-turn" : ""}`;
    element.dataset.id = item.id;
    element.tabIndex = 0;
    element.title = "Clique para selecionar o turno ou arraste para reordenar; no teclado, use Enter ou Alt + setas.";
    element.setAttribute("aria-label", `${item.name}, ${item.type === "enemy" ? "monstro" : item.type === "npc" ? "NPC" : "jogador"}${item.id === state.activeId ? ", turno atual" : ""}`);
    element.innerHTML = `<span class="initiative-avatar ${item.type}">${avatarFor(item)}</span><span class="initiative-meta"><strong>${escapeHtml(item.name)}</strong><small>${item.id === state.activeId ? "TURNO ATUAL" : item.type === "enemy" ? "MONSTRO" : item.type === "npc" ? "NPC" : "JOGADOR"}</small></span><button class="initiative-remove" aria-label="Remover ${escapeHtml(item.name)} da iniciativa" title="Remover da iniciativa">×</button>`;
    list.append(element);
  }
}
function showMenu(player, x, y) {
  menu.innerHTML = `<div class="menu-heading">${escapeHtml(player.name)}</div><div class="menu-actions"><button type="button" class="menu-edit">Editar</button><button type="button" class="menu-hide">Ocultar token</button></div><p class="menu-subtitle">Selecione as condições do personagem.</p><div class="condition-list">${CONDITIONS.map(([name, color]) => `<label class="condition-option"><input type="checkbox" value="${escapeHtml(name)}" ${player.conditions.includes(name) ? "checked" : ""}><span class="condition-dot" style="background:${color}"></span>${escapeHtml(name)}</label>`).join("")}</div><button class="menu-delete">${svg("trash")} Excluir participante da sessão</button>`;
  menu.dataset.id = player.id;
  menu.hidden = false;
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8))}px`;
}
function availablePosition(map, x, y, ignoredId) {
  const occupied = state.players.filter((player) => player.mapId === map.id && player.id !== ignoredId);
  const centerX = Math.max(0, Math.min(map.width, x));
  const centerY = Math.max(0, Math.min(map.height, y));
  for (let ring = 0; ring <= 50; ring++) {
    const steps = ring ? ring * 8 : 1;
    for (let step = 0; step < steps; step++) {
      const angle = step * 2 * Math.PI / steps;
      const candidateX = centerX + Math.cos(angle) * ring * 80;
      const candidateY = centerY + Math.sin(angle) * ring * 80;
      if (candidateX < 0 || candidateX > map.width || candidateY < 0 || candidateY > map.height) continue;
      if (occupied.every((player) => Math.hypot(player.x - candidateX, player.y - candidateY) >= 80)) return { x: candidateX, y: candidateY };
    }
  }
  return { x: centerX, y: centerY };
}
function movePlayerToMap(player, map) {
  const position = availablePosition(map, map.width / 2, map.height / 2, player.id);
  player.mapId = map.id;
  player.x = position.x;
  player.y = position.y;
}
function ensureInitiative(player) {
  if (state.initiative.some((item) => item.playerId === player.id)) return;
  const item = { id: uid(), playerId: player.id, type: player.type, name: player.name };
  state.initiative.push(item);
  if (!state.activeId) state.activeId = item.id;
}
function removeFromInitiative(playerId) {
  const removed = state.initiative.filter((item) => item.playerId === playerId);
  const activeIndex = state.initiative.findIndex((item) => item.id === state.activeId);
  const activeRemoved = removed.some((item) => item.id === state.activeId);
  const remaining = state.initiative.filter((item) => item.playerId !== playerId);
  if (activeRemoved) {
    const next = state.initiative.slice(activeIndex + 1).find((item) => item.playerId !== playerId) || remaining[0];
    state.activeId = next?.id || null;
  }
  state.initiative = remaining;
}
function hideParticipant(player) {
  player.mapId = null;
  removeFromInitiative(player.id);
  renderPlayers();
  renderInitiative();
  renderOrganizer();
  scheduleSave();
}
function addPlayer(name, image, type) {
  const rect = viewport.getBoundingClientRect();
  const map = currentMap();
  const position = availablePosition(map, (rect.width / 2 - view.x) / view.scale, (rect.height / 2 - view.y) / view.scale);
  const player = { id: uid(), name, image, type, mapId: map.id, x: position.x, y: position.y, conditions: [] };
  state.players.push(player);
  ensureInitiative(player);
  renderPlayers();
  renderInitiative();
  scheduleSave();
  notify(`${name} entrou na mesa.`);
}

function renderOrganizer() {
  const sessionNames = new Map();
  const sessionTotals = new Map();
  workspace.sessions.forEach((session) => sessionTotals.set(session.name, (sessionTotals.get(session.name) || 0) + 1));
  $("#session-select").innerHTML = workspace.sessions.map((session) => {
    const index = (sessionNames.get(session.name) || 0) + 1;
    sessionNames.set(session.name, index);
    const duplicate = sessionTotals.get(session.name) > 1;
    const label = duplicate ? `${session.name} (${index})` : session.name;
    return `<option value="${session.id}"${session.id === state.id ? " selected" : ""}>${escapeHtml(label)}</option>`;
  }).join("");
  $("#delete-session").disabled = workspace.sessions.length === 1;
  $("#map-list").innerHTML = state.maps.map((map) => {
    const count = state.players.filter((player) => player.mapId === map.id).length;
    return `<div class="map-list-item${map.id === state.activeMapId ? " selected" : ""}"><button type="button" class="map-select" data-map-id="${map.id}" ${map.id === state.activeMapId ? 'aria-current="true"' : ""}>${svg("image")}<span><strong>${escapeHtml(map.name)}</strong><small>${count} ${count === 1 ? "participante" : "participantes"} · ${map.image ? "imagem adicionada" : "sem imagem"}</small></span></button><button type="button" class="map-delete" data-map-id="${map.id}" aria-label="Excluir mapa ${escapeHtml(map.name)}" title="Excluir mapa" ${state.maps.length === 1 ? "disabled" : ""}>${svg("trash")}</button></div>`;
  }).join("");
  $("#player-assignments").innerHTML = state.players.length ? state.players.map((player) => {
    const unplaced = player.mapId === null && state.initiative.some((item) => item.playerId === player.id) ? "Sem mapa (na iniciativa)" : "Oculto";
    return `<label class="assignment"><span title="${escapeHtml(player.name)}">${escapeHtml(player.name)}</span><select data-player-id="${player.id}" aria-label="Mapa de ${escapeHtml(player.name)}"><option value=""${player.mapId === null ? " selected" : ""}>${unplaced}</option>${state.maps.map((map) => `<option value="${map.id}"${map.id === player.mapId ? " selected" : ""}>${escapeHtml(map.name)}</option>`).join("")}</select></label>`;
  }).join("") : '<p class="form-note">Nenhum participante nesta sessão ainda.</p>';
  $("#grid-enabled").checked = currentMap().grid.enabled;
  $("#grid-size").value = currentMap().grid.size;
}
function closeQuickMaps() {
  $("#quick-maps").hidden = true;
  $("#open-maps").setAttribute("aria-expanded", "false");
  $("#open-maps").classList.remove("active");
}
function refreshWorkspace() {
  menu.hidden = true;
  closeQuickMaps();
  renderMap();
  renderPlayers();
  renderInitiative();
  renderOrganizer();
  fitMap();
}
$("#open-maps").addEventListener("click", () => {
  const list = $("#quick-maps");
  if (!list.hidden) { closeQuickMaps(); return; }
  menu.hidden = true;
  list.innerHTML = `<div class="quick-maps-heading">MAPAS DA SESSÃO</div>${state.maps.map((map) => `<button type="button" class="quick-map-option" data-map-id="${map.id}" ${map.id === state.activeMapId ? 'aria-current="true"' : ""}>${svg("map")}<span>${escapeHtml(map.name)}</span>${map.id === state.activeMapId ? "<small>Atual</small>" : ""}</button>`).join("")}`;
  list.hidden = false;
  $("#open-maps").setAttribute("aria-expanded", "true");
  $("#open-maps").classList.add("active");
});
$("#quick-maps").addEventListener("click", (event) => {
  const button = event.target.closest(".quick-map-option");
  if (!button || !state.maps.some((map) => map.id === button.dataset.mapId)) return;
  if (state.activeMapId !== button.dataset.mapId) {
    state.activeMapId = button.dataset.mapId;
    refreshWorkspace();
    scheduleSave();
  } else closeQuickMaps();
  $("#open-maps").focus();
});
document.addEventListener("pointerdown", (event) => {
  if (!$("#quick-maps").hidden && !event.target.closest("#quick-maps, #open-maps")) closeQuickMaps();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#quick-maps").hidden) {
    closeQuickMaps();
    $("#open-maps").focus();
  }
});
$("#open-organizer").addEventListener("click", () => {
  renderOrganizer();
  $("#organizer-dialog").showModal();
});
function validateImportedSession(data) {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
  const validName = (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 40;
  const validImage = (value) => value === null || (typeof value === "string" && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value));
  const validType = (value) => ["player", "npc", "enemy"].includes(value);
  check(object(data) && data.format === "entre-mundos-session" && data.version === 1 && object(data.session), "Formato ou versão da sessão não reconhecido.");
  const source = data.session;
  check(validName(source.name) && Array.isArray(source.maps) && source.maps.length > 0 && Array.isArray(source.players) && Array.isArray(source.initiative), "Dados da sessão incompletos.");
  const mapIds = new Set();
  const playerIds = new Set();
  const initiativeIds = new Set();
  const initiativePlayers = new Set();
  const images = new Set();
  const maps = source.maps.map((map) => {
    check(object(map) && validId(map.id) && !mapIds.has(map.id) && validName(map.name), "Mapa inválido ou duplicado.");
    check(validImage(map.image) && Number.isFinite(map.width) && map.width > 0 && Number.isFinite(map.height) && map.height > 0, "Imagem ou dimensões de mapa inválidas.");
    check(object(map.grid) && typeof map.grid.enabled === "boolean" && Number.isInteger(map.grid.size) && map.grid.size >= 10 && map.grid.size <= 500, "Configuração de grade inválida.");
    mapIds.add(map.id);
    if (map.image) images.add(map.image);
    return { id: map.id, name: map.name, image: map.image, width: map.width, height: map.height, grid: { enabled: map.grid.enabled, size: map.grid.size } };
  });
  check(mapIds.has(source.activeMapId), "Mapa atual não encontrado.");
  const players = source.players.map((player) => {
    check(object(player) && validId(player.id) && !playerIds.has(player.id) && validName(player.name) && validType(player.type), "Participante inválido ou duplicado.");
    check(validImage(player.image) && (player.mapId === null || mapIds.has(player.mapId)) && Number.isFinite(player.x) && Number.isFinite(player.y), "Imagem ou posição de participante inválida.");
    check(Array.isArray(player.conditions) && player.conditions.every((condition) => CONDITIONS.some(([name]) => name === condition)) && new Set(player.conditions).size === player.conditions.length, "Condições de participante inválidas.");
    playerIds.add(player.id);
    if (player.image) images.add(player.image);
    return { id: player.id, name: player.name, type: player.type, image: player.image, mapId: player.mapId, x: player.x, y: player.y, conditions: [...player.conditions] };
  });
  const initiative = source.initiative.map((item) => {
    check(object(item) && validId(item.id) && !initiativeIds.has(item.id) && playerIds.has(item.playerId) && !initiativePlayers.has(item.playerId) && validType(item.type) && validName(item.name), "Iniciativa inválida ou duplicada.");
    initiativeIds.add(item.id);
    initiativePlayers.add(item.playerId);
    return { id: item.id, playerId: item.playerId, type: item.type, name: item.name };
  });
  check(source.activeId === null || initiativeIds.has(source.activeId), "Turno atual não encontrado.");
  return { session: { id: uid(), name: source.name, maps, activeMapId: source.activeMapId, players, initiative, activeId: source.activeId }, images };
}
function verifyImportedImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("O arquivo contém uma imagem inválida."));
    image.src = src;
  });
}
$("#export-session").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ format: "entre-mundos-session", version: 1, session: state }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${state.name.replace(/[<>:"\/\\|?*\x00-\x1f]/g, "_")}.json`;
  $("#organizer-dialog").append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$("#import-session").addEventListener("click", () => $("#session-file").click());
$("#session-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  $("#import-session").disabled = true;
  try {
    const { session, images } = validateImportedSession(JSON.parse(await file.text()));
    for (const image of images) await verifyImportedImage(image);
    workspace.sessions.push(session);
    workspace.activeSessionId = session.id;
    state = session;
    refreshWorkspace();
    scheduleSave();
    notify("Sessão importada como uma nova sessão.");
  } catch (error) {
    console.error("Erro ao importar sessão:", error);
    notify(`Não foi possível importar a sessão: ${error.message}`);
  } finally {
    $("#import-session").disabled = false;
    event.target.value = "";
  }
});
let renameTarget = null;
function openRename(target) {
  renameTarget = target;
  const isSession = target === "session";
  $("#rename-title").textContent = isSession ? "Renomear sessão." : "Renomear mapa.";
  $("#rename-name").value = isSession ? state.name : currentMap().name;
  $("#rename-dialog").showModal();
  $("#rename-name").select();
}
$("#rename-session").addEventListener("click", () => openRename("session"));
$("#rename-map").addEventListener("click", () => openRename("map"));
$("#rename-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("#rename-name");
  const name = input.value.trim();
  if (!name) { input.setCustomValidity("Informe um nome."); input.reportValidity(); return; }
  if (renameTarget === "session") state.name = name;
  else currentMap().name = name;
  $("#rename-dialog").close();
  renderMap();
  renderOrganizer();
  scheduleSave();
});
$("#rename-name").addEventListener("input", (event) => event.target.setCustomValidity(""));
$("#session-select").addEventListener("change", (event) => {
  const session = workspace.sessions.find((entry) => entry.id === event.target.value);
  if (!session) return;
  state = session;
  workspace.activeSessionId = session.id;
  refreshWorkspace();
  scheduleSave();
});
$("#session-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("#new-session-name");
  const name = input.value.trim();
  if (!name) { input.setCustomValidity("Informe o nome da sessão."); input.reportValidity(); return; }
  state = newSession(name);
  workspace.sessions.push(state);
  workspace.activeSessionId = state.id;
  event.target.reset();
  refreshWorkspace();
  scheduleSave();
});
$("#new-session-name").addEventListener("input", (event) => event.target.setCustomValidity(""));
$("#delete-session").addEventListener("click", () => {
  if (workspace.sessions.length <= 1) return;
  if (!confirm(`Excluir a sessão "${state.name}" e todos os seus mapas e jogadores? Esta ação não pode ser desfeita.`)) return;
  workspace.sessions = workspace.sessions.filter((session) => session.id !== state.id);
  state = workspace.sessions[0];
  workspace.activeSessionId = state.id;
  refreshWorkspace();
  scheduleSave();
});
$("#map-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("#new-map-name");
  const name = input.value.trim();
  if (!name) { input.setCustomValidity("Informe o nome do mapa."); input.reportValidity(); return; }
  const map = newMap(name);
  state.maps.push(map);
  state.activeMapId = map.id;
  event.target.reset();
  refreshWorkspace();
  scheduleSave();
});
$("#new-map-name").addEventListener("input", (event) => event.target.setCustomValidity(""));
$("#map-list").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-map-id]");
  if (!button) return;
  const map = state.maps.find((entry) => entry.id === button.dataset.mapId);
  if (!map) return;
  if (button.classList.contains("map-delete")) {
    if (state.maps.length <= 1) return;
    const destination = state.maps.find((entry) => entry.id !== map.id);
    if (!confirm(`Excluir o mapa "${map.name}"? Os participantes nele serão movidos para "${destination.name}". Esta ação não pode ser desfeita.`)) return;
    state.players.filter((player) => player.mapId === map.id).forEach((player) => movePlayerToMap(player, destination));
    state.maps = state.maps.filter((entry) => entry.id !== map.id);
    if (state.activeMapId === map.id) state.activeMapId = destination.id;
  } else {
    state.activeMapId = map.id;
  }
  refreshWorkspace();
  scheduleSave();
});
$("#player-assignments").addEventListener("change", (event) => {
  const player = state.players.find((entry) => entry.id === event.target.dataset.playerId);
  if (!player) return;
  if (!event.target.value) {
    hideParticipant(player);
    return;
  }
  const map = state.maps.find((entry) => entry.id === event.target.value);
  if (!map || player.mapId === map.id) return;
  movePlayerToMap(player, map);
  ensureInitiative(player);
  renderPlayers();
  renderInitiative();
  renderOrganizer();
  scheduleSave();
});
function updateGrid() {
  renderMap();
  renderOrganizer();
  scheduleSave();
}
$("#toggle-grid").addEventListener("click", () => {
  currentMap().grid.enabled = !currentMap().grid.enabled;
  updateGrid();
});
$("#grid-enabled").addEventListener("change", (event) => {
  currentMap().grid.enabled = event.target.checked;
  updateGrid();
});
$("#grid-size").addEventListener("change", (event) => {
  const size = event.target.valueAsNumber;
  if (!Number.isInteger(size) || size < 10 || size > 500) {
    event.target.setCustomValidity("Informe um valor inteiro entre 10 e 500.");
    event.target.reportValidity();
    return;
  }
  event.target.setCustomValidity("");
  currentMap().grid.size = size;
  updateGrid();
});
$("#grid-size").addEventListener("input", (event) => event.target.setCustomValidity(""));
$("#fullscreen-button").addEventListener("click", async () => {
  try {
    await document.documentElement.requestFullscreen();
  } catch (error) {
    console.error("Erro ao abrir tela cheia:", error);
    notify("Não foi possível abrir a tela cheia neste navegador.");
  }
});
$("#exit-fullscreen").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
  } catch (error) {
    console.error("Erro ao sair da tela cheia:", error);
    notify("Não foi possível sair da tela cheia. Pressione Esc.");
  }
});
document.addEventListener("fullscreenchange", () => {
  document.body.classList.toggle("presentation-mode", Boolean(document.fullscreenElement));
  menu.hidden = true;
});

$("#map-upload").addEventListener("click", () => $("#map-file").click());
$("#empty-upload").addEventListener("click", () => $("#map-file").click());
$("#map-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const session = state;
  const map = currentMap();
  try {
    const image = await readImage(file);
    if (!workspace.sessions.includes(session) || !session.maps.includes(map)) {
      notify("O mapa foi excluído antes de a imagem terminar de carregar.");
      return;
    }
    const oldWidth = map.width;
    const oldHeight = map.height;
    map.image = image.src;
    map.width = 1600;
    map.height = 1600 * image.height / image.width;
    session.players.filter((player) => player.mapId === map.id).forEach((player) => { player.x = player.x / oldWidth * map.width; player.y = player.y / oldHeight * map.height; });
    if (state === session && state.activeMapId === map.id) {
      renderMap();
      renderPlayers();
      fitMap();
    }
    scheduleSave();
    notify("Mapa adicionado à mesa.");
  } catch (error) {
    console.error(error);
    notify(error.message);
  } finally { event.target.value = ""; }
});
function renderParticipantLibrary() {
  const list = $("#participant-list");
  list.innerHTML = state.players.length ? state.players.map((player) => {
    const map = state.maps.find((entry) => entry.id === player.mapId);
    const inInitiative = state.initiative.some((item) => item.playerId === player.id);
    const location = map ? map.name : inInitiative ? "Sem mapa" : "Oculto";
    const type = player.type === "enemy" ? "Monstro" : player.type === "npc" ? "NPC" : "Jogador";
    return `<div class="library-item"><button type="button" class="library-add" data-id="${player.id}" aria-label="Adicionar ${escapeHtml(player.name)} ao mapa"><span class="library-avatar">${avatarFor({ playerId: player.id, type: player.type, name: player.name })}</span><span class="library-meta"><strong>${escapeHtml(player.name)}</strong><small>${type} · ${escapeHtml(location)}</small></span><span class="library-add-label">Adicionar</span></button><button type="button" class="library-edit" data-id="${player.id}" aria-label="Editar ${escapeHtml(player.name)}">Editar</button></div>`;
  }).join("") : '<p class="form-note">Nenhum participante cadastrado.</p>';
}
function setImagePreview() {
  $("#image-preview").innerHTML = playerImage ? `<img src="${playerImage}" alt="">` : svg("user");
  $("#remove-player-image").hidden = !playerImage;
}
function openParticipantDialog(id = null) {
  const player = id ? state.players.find((entry) => entry.id === id) : null;
  if (id && !player) { notify("Participante não encontrado."); return; }
  editingParticipantId = id;
  $("#participant-library").hidden = Boolean(player);
  $("#participant-title").textContent = player ? "Editar participante." : "Adicionar participante.";
  $("#participant-form-heading").textContent = player ? "Altere os dados cadastrados." : "Ou cadastre um novo participante.";
  $("#save-participant span").textContent = player ? "Salvar alterações" : "Adicionar";
  if (player) {
    $(`input[name="participant-type"][value="${player.type}"]`).checked = true;
    $("#player-name").value = player.name;
    playerImage = player.image;
    setImagePreview();
    updateParticipantType();
  } else renderParticipantLibrary();
  if (!$("#player-dialog").open) $("#player-dialog").showModal();
}
$("#add-player").addEventListener("click", () => openParticipantDialog());
$("#help-button").addEventListener("click", () => $("#help-dialog").showModal());
$("#add-initiative").addEventListener("click", () => openParticipantDialog());
document.querySelectorAll(".close-dialog").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
function updateParticipantType() {
  const type = $('input[name="participant-type"]:checked').value;
  const isPlayer = type === "player";
  $("#participant-name-optional").hidden = isPlayer;
  $("#player-name").required = isPlayer;
  $("#player-name").setCustomValidity("");
  $("#player-name").placeholder = isPlayer ? "Ex.: Agatha Volkomenn" : type === "npc" ? "Ex.: Contato" : "Ex.: Criatura";
  $("#participant-note").textContent = editingParticipantId ? "O tipo, o nome e a imagem serão atualizados na mesa." : "O participante receberá um token no mapa e entrará na iniciativa.";
}
$("#participant-list").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-id]");
  if (!button) return;
  const player = state.players.find((entry) => entry.id === button.dataset.id);
  if (!player) { notify("Participante não encontrado."); return; }
  if (button.classList.contains("library-edit")) {
    openParticipantDialog(player.id);
    return;
  }
  if (player.mapId !== state.activeMapId) movePlayerToMap(player, currentMap());
  ensureInitiative(player);
  renderPlayers();
  renderInitiative();
  renderOrganizer();
  scheduleSave();
  $("#player-dialog").close();
  notify(`${player.name} está neste mapa.`);
});
$("#player-form").addEventListener("change", (event) => {
  if (event.target.name === "participant-type") updateParticipantType();
});
$("#player-dialog").addEventListener("close", () => {
  playerImageRequest++;
  $("#player-form").reset();
  $('#player-form button[type="submit"]').disabled = false;
  playerImage = null;
  editingParticipantId = null;
  setImagePreview();
  updateParticipantType();
});
$("#remove-player-image").addEventListener("click", () => {
  playerImageRequest++;
  playerImage = null;
  $("#player-image").value = "";
  $('#player-form button[type="submit"]').disabled = false;
  setImagePreview();
});
$("#player-image").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const request = ++playerImageRequest;
  const submit = $('#player-form button[type="submit"]');
  submit.disabled = true;
  try {
    const image = await readImage(file);
    if (request !== playerImageRequest) return;
    playerImage = image.src;
    setImagePreview();
  } catch (error) {
    if (request !== playerImageRequest) return;
    console.error(error);
    notify(error.message);
    event.target.value = "";
  } finally {
    if (request === playerImageRequest) submit.disabled = false;
  }
});
$("#player-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const type = $('input[name="participant-type"]:checked').value;
  let name = $("#player-name").value.trim();
  if (type === "player" && !name) { $("#player-name").setCustomValidity("Informe o nome do personagem."); $("#player-name").reportValidity(); return; }
  $("#player-name").setCustomValidity("");
  name ||= type === "enemy" ? "Monstro" : "NPC";
  if (editingParticipantId) {
    const player = state.players.find((entry) => entry.id === editingParticipantId);
    if (!player) { notify("Participante não encontrado."); return; }
    player.name = name;
    player.type = type;
    player.image = playerImage;
    state.initiative.filter((item) => item.playerId === player.id).forEach((item) => { item.name = name; item.type = type; });
    renderPlayers();
    renderInitiative();
    renderOrganizer();
    scheduleSave();
    notify(`${name} foi atualizado.`);
  } else {
    addPlayer(name, playerImage, type);
  }
  $("#player-dialog").close();
});
$("#player-name").addEventListener("input", (event) => event.target.setCustomValidity(""));
$("#next-turn").addEventListener("click", () => {
  if (!state.initiative.length) { notify("Adicione participantes à iniciativa primeiro."); return; }
  const index = state.initiative.findIndex((item) => item.id === state.activeId);
  state.activeId = state.initiative[(index + 1) % state.initiative.length].id;
  renderInitiative();
  scheduleSave();
});
function selectTurn(id, focus = false) {
  if (!state.initiative.some((item) => item.id === id)) return;
  if (state.activeId !== id) {
    state.activeId = id;
    renderInitiative();
    scheduleSave();
  }
  if (focus) document.querySelector(`.initiative-item[data-id="${id}"]`)?.focus();
}
$("#initiative-list").addEventListener("click", (event) => {
  const button = event.target.closest(".initiative-remove");
  if (!button) {
    const item = event.target.closest(".initiative-item");
    if (item && event.detail === 0) selectTurn(item.dataset.id, true);
    return;
  }
  const id = button.closest(".initiative-item").dataset.id;
  const index = state.initiative.findIndex((item) => item.id === id);
  state.initiative.splice(index, 1);
  if (state.activeId === id) state.activeId = state.initiative[index % state.initiative.length]?.id || null;
  renderInitiative();
  scheduleSave();
});
function moveInitiative(id, targetId) {
  const from = state.initiative.findIndex((item) => item.id === id);
  const to = state.initiative.findIndex((item) => item.id === targetId);
  if (from < 0 || to < 0) return;
  const [moved] = state.initiative.splice(from, 1);
  state.initiative.splice(to, 0, moved);
  renderInitiative();
  scheduleSave();
}
$("#initiative-list").addEventListener("pointerdown", (event) => {
  const item = event.target.closest(".initiative-item");
  if (!item || event.target.closest("button") || event.button !== 0) return;
  initiativeDrag = { id: item.dataset.id, x: event.clientX, y: event.clientY, targetId: null, moved: false };
  $("#initiative-list").setPointerCapture(event.pointerId);
});
$("#initiative-list").addEventListener("pointermove", (event) => {
  if (!initiativeDrag) return;
  if (Math.abs(event.clientX - initiativeDrag.x) + Math.abs(event.clientY - initiativeDrag.y) < 5 && !initiativeDrag.moved) return;
  initiativeDrag.moved = true;
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".initiative-item");
  initiativeDrag.targetId = target?.dataset.id || null;
  document.querySelectorAll(".dragging, .drop-target").forEach((item) => item.classList.remove("dragging", "drop-target"));
  document.querySelector(`.initiative-item[data-id="${initiativeDrag.id}"]`)?.classList.add("dragging");
  if (target && target.dataset.id !== initiativeDrag.id) target.classList.add("drop-target");
});
function finishInitiativeDrag(event) {
  if (event.type === "pointerup" && initiativeDrag?.moved && initiativeDrag.targetId && initiativeDrag.targetId !== initiativeDrag.id) {
    moveInitiative(initiativeDrag.id, initiativeDrag.targetId);
  } else if (event.type === "pointerup" && initiativeDrag && !initiativeDrag.moved) {
    selectTurn(initiativeDrag.id);
  }
  initiativeDrag = null;
  document.querySelectorAll(".dragging, .drop-target").forEach((item) => item.classList.remove("dragging", "drop-target"));
}
$("#initiative-list").addEventListener("pointerup", finishInitiativeDrag);
$("#initiative-list").addEventListener("pointercancel", finishInitiativeDrag);
$("#initiative-list").addEventListener("keydown", (event) => {
  const item = event.target.closest(".initiative-item");
  if (!item || event.target.closest(".initiative-remove")) return;
  if (!event.altKey && ["Enter", " "].includes(event.key)) {
    event.preventDefault();
    selectTurn(item.dataset.id, true);
    return;
  }
  if (!event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  const index = state.initiative.findIndex((entry) => entry.id === item.dataset.id);
  const target = state.initiative[index + (event.key === "ArrowLeft" ? -1 : 1)];
  if (!target) return;
  event.preventDefault();
  const id = item.dataset.id;
  moveInitiative(id, target.id);
  document.querySelector(`.initiative-item[data-id="${id}"]`)?.focus();
});

viewport.addEventListener("wheel", (event) => { event.preventDefault(); zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY); }, { passive: false });
let pointerAction = null;
viewport.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  menu.hidden = true;
  const token = event.target.closest(".token");
  if (token) {
    const player = state.players.find((entry) => entry.id === token.dataset.id);
    pointerAction = { type: "token", id: player.id, startX: event.clientX, startY: event.clientY, x: player.x, y: player.y, moved: false };
  } else {
    pointerAction = { type: "pan", startX: event.clientX, startY: event.clientY, x: view.x, y: view.y };
    viewport.classList.add("panning");
  }
  viewport.setPointerCapture(event.pointerId);
});
viewport.addEventListener("pointermove", (event) => {
  if (!pointerAction) return;
  const dx = event.clientX - pointerAction.startX;
  const dy = event.clientY - pointerAction.startY;
  if (pointerAction.type === "pan") {
    view.x = pointerAction.x + dx;
    view.y = pointerAction.y + dy;
    applyView();
  } else {
    const player = state.players.find((entry) => entry.id === pointerAction.id);
    if (!player) return;
    player.x = Math.max(0, Math.min(currentMap().width, pointerAction.x + dx / view.scale));
    player.y = Math.max(0, Math.min(currentMap().height, pointerAction.y + dy / view.scale));
    pointerAction.moved ||= Math.abs(dx) + Math.abs(dy) > 2;
    const token = document.querySelector(`.token[data-id="${player.id}"]`);
    token.style.left = `${player.x}px`;
    token.style.top = `${player.y}px`;
  }
});
function finishPointer(event) {
  if (pointerAction?.type === "token" && pointerAction.moved) scheduleSave();
  else if (pointerAction?.type === "token" && event.type === "pointerup") {
    const player = state.players.find((entry) => entry.id === pointerAction.id);
    if (player) showMenu(player, event.clientX, event.clientY);
  }
  pointerAction = null;
  viewport.classList.remove("panning");
}
viewport.addEventListener("pointerup", finishPointer);
viewport.addEventListener("pointercancel", finishPointer);
viewport.addEventListener("contextmenu", (event) => {
  const token = event.target.closest(".token");
  if (!token) return;
  event.preventDefault();
  const player = state.players.find((entry) => entry.id === token.dataset.id);
  if (player) showMenu(player, event.clientX, event.clientY);
});
viewport.addEventListener("keydown", (event) => {
  const token = event.target.closest(".token");
  if (!token || !["Enter", " "].includes(event.key)) return;
  event.preventDefault();
  const player = state.players.find((entry) => entry.id === token.dataset.id);
  const rect = token.getBoundingClientRect();
  if (player) showMenu(player, rect.right, rect.top);
});
menu.addEventListener("change", (event) => {
  if (event.target.type !== "checkbox") return;
  const player = state.players.find((entry) => entry.id === menu.dataset.id);
  if (!player) return;
  if (event.target.checked) player.conditions.push(event.target.value);
  else player.conditions = player.conditions.filter((name) => name !== event.target.value);
  renderPlayers();
  scheduleSave();
});
menu.addEventListener("click", (event) => {
  const id = menu.dataset.id;
  const player = state.players.find((entry) => entry.id === id);
  if (!player) return;
  if (event.target.closest(".menu-edit")) {
    menu.hidden = true;
    openParticipantDialog(id);
    return;
  }
  if (event.target.closest(".menu-hide")) {
    menu.hidden = true;
    hideParticipant(player);
    notify(`${player.name} foi ocultado do mapa e da iniciativa.`);
    return;
  }
  if (!event.target.closest(".menu-delete") || !confirm(`Excluir "${player.name}" da sessão e da iniciativa? Esta ação não pode ser desfeita.`)) return;
  state.players = state.players.filter((entry) => entry.id !== id);
  removeFromInitiative(id);
  menu.hidden = true;
  renderPlayers();
  renderInitiative();
  renderOrganizer();
  scheduleSave();
  notify(`${player.name} foi removido da mesa.`);
});
document.addEventListener("pointerdown", (event) => { if (!menu.hidden && !menu.contains(event.target) && !event.target.closest(".token")) menu.hidden = true; });
document.addEventListener("keydown", (event) => { if (event.key === "Escape") menu.hidden = true; });
$("#zoom-in").addEventListener("click", () => zoomCenter(1.25));
$("#zoom-out").addEventListener("click", () => zoomCenter(1 / 1.25));
$("#fit-map").addEventListener("click", fitMap);
$("#zoom-fit").addEventListener("click", fitMap);
let viewportSize = null;
window.addEventListener("resize", () => {
  if (!menu.hidden) menu.hidden = true;
  const rect = viewport.getBoundingClientRect();
  if (viewportSize) {
    view.x += (rect.width - viewportSize.width) / 2;
    view.y += (rect.height - viewportSize.height) / 2;
    applyView();
  }
  viewportSize = { width: rect.width, height: rect.height };
});

function migrateLegacy(legacy) {
  const session = newSession("Sessão 1");
  const map = session.maps[0];
  map.image = legacy.map;
  map.width = legacy.width;
  map.height = legacy.height;
  session.players = legacy.players.map((player) => ({ ...player, mapId: map.id }));
  session.initiative = legacy.initiative;
  session.activeId = legacy.activeId;
  return { version: 2, sessions: [session], activeSessionId: session.id };
}
function migrateParticipants(session) {
  let changed = false;
  for (const player of session.players) {
    if (!player.type) {
      player.type = session.initiative.find((item) => item.playerId === player.id)?.type || "player";
      changed = true;
    }
  }
  for (const item of session.initiative) {
    if (!item.playerId) {
      const player = { id: uid(), name: item.name, type: item.type, image: null, mapId: null, x: 0, y: 0, conditions: [] };
      session.players.push(player);
      item.playerId = player.id;
      changed = true;
    }
  }
  return changed;
}

async function init() {
  let migrated = false;
  try {
    db = await openStorage();
    const stored = await requestResult(db.transaction("mesa", "readonly").objectStore("mesa").get("atual"));
    if (stored) {
      if (stored.version === 2 && Array.isArray(stored.sessions) && stored.sessions.length && stored.sessions.some((session) => session.id === stored.activeSessionId)) {
        workspace = stored;
      } else if (!stored.version && Array.isArray(stored.players) && Array.isArray(stored.initiative) && stored.width > 0 && stored.height > 0) {
        workspace = migrateLegacy(stored);
        migrated = true;
      } else {
        throw new Error("Formato de mesa não reconhecido. Os dados originais não foram alterados.");
      }
      for (const session of workspace.sessions) {
        if (migrateParticipants(session)) migrated = true;
      }
      state = workspace.sessions.find((session) => session.id === workspace.activeSessionId);
    }
  } catch (error) {
    console.error("Erro ao carregar a mesa:", error);
    if (db) db.close();
    db = null;
    $("#save-status").textContent = "Armazenamento indisponível";
    notify("Não foi possível carregar a mesa. Alterações não serão salvas.");
  }
  refreshWorkspace();
  const rect = viewport.getBoundingClientRect();
  viewportSize = { width: rect.width, height: rect.height };
  if (migrated) scheduleSave();
}
init();
