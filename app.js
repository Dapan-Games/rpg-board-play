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
  return { id: uid(), name, image: null, width: 1600, height: 1000, grid: { enabled: false, size: 70 }, isDark: false, wallAuto: true, wallSensitivity: 50, wallEdits: [] };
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
const THEME_KEY = "entre-mundos-theme";
const THEMES = {
  blue: { accent: "#78a9ff", soft: "#a8c7ff", active: "#1c2a40" },
  violet: { accent: "#b59cff", soft: "#d1c3ff", active: "#2d2743" },
  green: { accent: "#78c59c", soft: "#acdabc", active: "#20372b" },
  amber: { accent: "#e7b86d", soft: "#f1cf96", active: "#3a3020" },
  rose: { accent: "#e79aad", soft: "#f2bdc8", active: "#402731" },
  cyan: { accent: "#70d0d6", soft: "#a5e3e6", active: "#20383b" }
};
const viewport = $("#viewport");
const world = $("#world");
const gridCoordinates = $("#grid-coordinates");
const menu = $("#context-menu");
const darknessCanvas = $("#world-darkness");
const wallsCanvas = $("#world-walls");
let lightingFrame = null;
let normalCache = null;
let wallMaskCache = null;
const visibilityCache = new WeakMap();
let wallTool = "add";
let wallStroke = null;
let coordinateFrame = null;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function applyTheme(themeName) {
  const theme = THEMES[themeName] || THEMES.blue;
  document.documentElement.style.setProperty("--accent", theme.accent);
  document.documentElement.style.setProperty("--accent-soft", theme.soft);
  document.documentElement.style.setProperty("--accent-active", theme.active);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#0b0d10");
  document.querySelectorAll(".theme-color").forEach((button) => {
    const selected = button.dataset.theme === (THEMES[themeName] ? themeName : "blue");
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-checked", String(selected));
  });
  document.querySelectorAll(".initiative-item.active-turn").forEach((item) => {
    item.style.background = theme.active;
  });
  return THEMES[themeName] ? themeName : "blue";
}
function loadTheme() {
  try {
    return applyTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return applyTheme("blue");
  }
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
  scheduleCoordinates();
}
function columnName(index) {
  let name = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + (value - 1) % 26) + name;
  }
  return name;
}
function scheduleCoordinates() {
  if (!currentMap().grid.enabled) {
    gridCoordinates.hidden = true;
    gridCoordinates.replaceChildren();
    if (coordinateFrame !== null) cancelAnimationFrame(coordinateFrame);
    coordinateFrame = null;
    return;
  }
  gridCoordinates.hidden = false;
  if (coordinateFrame !== null) return;
  coordinateFrame = requestAnimationFrame(() => {
    coordinateFrame = null;
    renderCoordinates();
  });
}
function renderCoordinates() {
  const map = currentMap();
  const rect = viewport.getBoundingClientRect();
  const size = map.grid.size;
  const gap = 12 / view.scale;
  const columnSpacing = Math.max(24, columnName(Math.ceil(map.width / size) - 1).length * 11 + 10);
  const fragment = document.createDocumentFragment();
  gridCoordinates.style.setProperty("--coordinate-scale", 1 / view.scale);
  const addLabel = (text, x, y) => {
    const label = document.createElement("span");
    label.className = "grid-coordinate";
    label.textContent = text;
    label.style.left = `${x}px`;
    label.style.top = `${y}px`;
    fragment.append(label);
  };
  const forVisibleCoordinates = (offset, viewportSize, length, spacing, callback) => {
    const step = Math.max(1, Math.ceil(spacing / (size * view.scale)));
    const first = Math.max(0, Math.floor(-offset / view.scale / size));
    const last = Math.min(Math.ceil(length / size) - 1, Math.floor((viewportSize - offset) / view.scale / size));
    const start = Math.ceil(first / step) * step;
    const count = Math.min(2000, Math.max(0, Math.floor((last - start) / step) + 1));
    if (!Number.isFinite(count)) return;
    let previousCenter = -Infinity;
    for (let i = 0; i < count; i++) {
      const index = start + i * step;
      const center = (index * size + Math.min((index + 1) * size, length)) / 2;
      if ((center - previousCenter) * view.scale < spacing) continue;
      callback(index, center);
      previousCenter = center;
    }
  };
  const top = view.y - 12;
  const bottom = view.y + map.height * view.scale + 12;
  if ((top >= -12 && top <= rect.height + 12) || (bottom >= -12 && bottom <= rect.height + 12)) {
    forVisibleCoordinates(view.x, rect.width, map.width, columnSpacing, (index, x) => {
      if (top >= -12 && top <= rect.height + 12) addLabel(columnName(index), x, -gap);
      if (bottom >= -12 && bottom <= rect.height + 12) addLabel(columnName(index), x, map.height + gap);
    });
  }
  const left = view.x - 12;
  const right = view.x + map.width * view.scale + 12;
  if ((left >= -12 && left <= rect.width + 12) || (right >= -12 && right <= rect.width + 12)) {
    forVisibleCoordinates(view.y, rect.height, map.height, 24, (index, y) => {
      if (left >= -12 && left <= rect.width + 12) addLabel(String(index + 1), -gap, y);
      if (right >= -12 && right <= rect.width + 12) addLabel(String(index + 1), map.width + gap, y);
    });
  }
  gridCoordinates.replaceChildren(fragment);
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
function lightReaches(player, x, y, gridSize) {
  const dx = x - player.x;
  const dy = y - player.y;
  const distance = Math.hypot(dx, dy);
  const light = player.light || "none";
  if (distance <= gridSize * (light === "torch" ? 6 : 3)) return true;
  if (light !== "flashlight" || distance > gridSize * 6) return false;
  const direction = player.facing ?? -Math.PI / 2;
  return (dx * Math.cos(direction) + dy * Math.sin(direction)) / distance >= Math.SQRT1_2;
}
function buildNormalMap(map, width, height) {
  if (!map.image) { normalCache = null; return null; }
  if (normalCache && normalCache.image === map.image && normalCache.width === width && normalCache.height === height) return normalCache;
  const cache = { image: map.image, width, height, normals: null, failed: false };
  normalCache = cache;
  const image = new Image();
  image.onload = () => {
    try {
      const source = document.createElement("canvas");
      source.width = width;
      source.height = height;
      const context = source.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height).data;
      const heights = new Float32Array(width * height);
      const normals = new Float32Array(width * height * 3);
      for (let i = 0; i < heights.length; i++) {
        const j = i * 4;
        heights[i] = (pixels[j] * 0.299 + pixels[j + 1] * 0.587 + pixels[j + 2] * 0.114) / 255;
      }
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          const nx = (heights[y * width + Math.max(0, x - 1)] - heights[y * width + Math.min(width - 1, x + 1)]) * 2;
          const ny = (heights[Math.max(0, y - 1) * width + x] - heights[Math.min(height - 1, y + 1) * width + x]) * 2;
          const length = Math.hypot(nx, ny, 1);
          normals[i * 3] = nx / length;
          normals[i * 3 + 1] = ny / length;
          normals[i * 3 + 2] = 1 / length;
        }
      }
      cache.normals = normals;
      if (normalCache === cache) { wallMaskCache = null; scheduleLighting(); }
    } catch (error) {
      console.error("Erro ao gerar normal map:", error);
      cache.failed = true;
      if (normalCache === cache) {
        notify("Não foi possível detectar as paredes. Desative a detecção automática ou troque a imagem.");
        scheduleLighting();
      }
    }
  };
  image.onerror = () => {
    console.error("Não foi possível carregar a imagem para gerar o normal map.");
    cache.failed = true;
    if (normalCache === cache) {
      notify("Não foi possível detectar as paredes. Desative a detecção automática ou troque a imagem.");
      scheduleLighting();
    }
  };
  image.src = map.image;
  return cache;
}
function buildWallMask(map, width, height, normal) {
  if (wallMaskCache && wallMaskCache.map === map && wallMaskCache.width === width && wallMaskCache.height === height && wallMaskCache.normals === normal?.normals) return wallMaskCache;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const pixels = context.createImageData(width, height);
  if (map.wallAuto !== false && normal?.normals) {
    const threshold = 0.1 + (100 - (map.wallSensitivity ?? 50)) * 0.004;
    for (let i = 0; i < width * height; i++) {
      const nx = normal.normals[i * 3];
      const ny = normal.normals[i * 3 + 1];
      if (Math.hypot(nx, ny) >= threshold) pixels.data[i * 4 + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
  context.setTransform(width / map.width, 0, 0, height / map.height, 0, 0);
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = "#fff";
  context.fillStyle = "#fff";
  for (const edit of map.wallEdits || []) {
    context.globalCompositeOperation = edit.mode === "erase" ? "destination-out" : "source-over";
    context.lineWidth = edit.radius * 2;
    context.beginPath();
    context.moveTo(edit.points[0].x, edit.points[0].y);
    for (let i = 1; i < edit.points.length; i++) context.lineTo(edit.points[i].x, edit.points[i].y);
    context.stroke();
    if (edit.points.length === 1) {
      context.beginPath();
      context.arc(edit.points[0].x, edit.points[0].y, edit.radius, 0, Math.PI * 2);
      context.fill();
    }
  }
  const data = context.getImageData(0, 0, width, height).data;
  const walls = new Uint8Array(width * height);
  let count = 0;
  for (let i = 0; i < walls.length; i++) {
    if (data[i * 4 + 3] >= 128) { walls[i] = 1; count++; }
  }
  wallMaskCache = { map, width, height, normals: normal?.normals, walls, count };
  return wallMaskCache;
}
function visibleCells(walls, width, height, centerX, centerY, radius) {
  const visible = new Uint8Array(width * height);
  visible[centerY * width + centerX] = 1;
  const octants = [
    (d, c) => [c, -d], (d, c) => [d, -c],
    (d, c) => [d, c], (d, c) => [c, d],
    (d, c) => [-c, d], (d, c) => [-d, c],
    (d, c) => [-d, -c], (d, c) => [-c, -d]
  ];
  for (const transform of octants) {
    let open = [[0, 1]];
    const [stepX, stepY] = transform(1, 0);
    const edge = stepX > 0 ? width - 1 - centerX : stepX < 0 ? centerX : stepY > 0 ? height - 1 - centerY : centerY;
    for (let depth = 1; depth <= Math.min(radius, edge) && open.length; depth++) {
      const blocked = [];
      for (let column = 0; column <= depth; column++) {
        const [dx, dy] = transform(depth, column);
        const x = centerX + dx;
        const y = centerY + dy;
        if (x < 0 || x >= width || y < 0 || y >= height) continue;
        const start = Math.max(0, (column - 0.5) / (depth + 0.5));
        const end = Math.min(1, (column + 0.5) / (depth - 0.5));
        if (!open.some(([a, b]) => end > a && start < b)) continue;
        const index = y * width + x;
        visible[index] = 1;
        if (walls[index]) blocked.push([start, end]);
      }
      if (!blocked.length) continue;
      blocked.sort((a, b) => a[0] - b[0]);
      const next = [];
      for (const [start, end] of open) {
        let cursor = start;
        for (const [a, b] of blocked) {
          if (b <= cursor || a >= end) continue;
          if (a > cursor) next.push([cursor, Math.min(a, end)]);
          cursor = Math.max(cursor, b);
          if (cursor >= end) break;
        }
        if (cursor < end) next.push([cursor, end]);
      }
      open = next;
    }
  }
  return visible;
}
function drawWallPreview(mask) {
  wallsCanvas.width = mask.width;
  wallsCanvas.height = mask.height;
  const context = wallsCanvas.getContext("2d");
  const image = context.createImageData(mask.width, mask.height);
  for (let i = 0; i < mask.walls.length; i++) {
    if (!mask.walls[i]) continue;
    image.data[i * 4] = 255;
    image.data[i * 4 + 1] = 65;
    image.data[i * 4 + 2] = 65;
    image.data[i * 4 + 3] = 150;
  }
  context.putImageData(image, 0, 0);
}
function scheduleLighting() {
  if (lightingFrame !== null) return;
  lightingFrame = requestAnimationFrame(() => {
    lightingFrame = null;
    renderLighting();
  });
}
function renderLighting() {
  const map = currentMap();
  const dark = Boolean(map.isDark);
  const editing = !$("#wall-panel").hidden;
  darknessCanvas.hidden = !dark;
  wallsCanvas.hidden = !editing;
  const lights = dark ? state.players.filter((player) => player.mapId === map.id && player.type === "player") : [];
  if (!dark && !editing) {
    for (const token of $("#tokens-layer").children) token.hidden = false;
    return;
  }
  const scale = Math.min(1, 512 / Math.max(map.width, map.height));
  const width = Math.max(1, Math.round(map.width * scale));
  const height = Math.max(1, Math.round(map.height * scale));
  if (darknessCanvas.width !== width || darknessCanvas.height !== height) {
    darknessCanvas.width = width;
    darknessCanvas.height = height;
  }
  const normal = buildNormalMap(map, width, height);
  const context = darknessCanvas.getContext("2d");
  const overlay = context.createImageData(width, height);
  for (let i = 3; i < overlay.data.length; i += 4) overlay.data[i] = 235;
  if (map.image && map.wallAuto !== false && !normal?.normals) {
    for (const token of $("#tokens-layer").children) {
      const player = state.players.find((entry) => entry.id === token.dataset.id);
      token.hidden = Boolean(dark && player && player.type !== "player");
    }
    if (dark) context.putImageData(overlay, 0, 0);
    if (editing) {
      wallsCanvas.width = width;
      wallsCanvas.height = height;
      $("#wall-status").textContent = normal?.failed ? "Falha na detecção automática." : "Detectando paredes...";
    }
    return;
  }
  const mask = buildWallMask(map, width, height, normal);
  if (editing) {
    drawWallPreview(mask);
    $("#wall-status").textContent = "Paredes marcadas em vermelho.";
  }
  const normals = normal?.normals;
  const scaleX = width / map.width;
  const scaleY = height / map.height;
  const sources = lights.map((light) => {
    const reach = map.grid.size * (light.light === "none" || !light.light ? 3 : 6);
    const centerX = Math.max(0, Math.min(width - 1, Math.floor(light.x * scaleX)));
    const centerY = Math.max(0, Math.min(height - 1, Math.floor(light.y * scaleY)));
    const radius = Math.min(Math.max(width, height), Math.ceil(reach * Math.max(scaleX, scaleY)) + 1);
    if (!mask.count) return { light, visible: null };
    let cached = visibilityCache.get(light);
    if (!cached || cached.mask !== mask || cached.x !== centerX || cached.y !== centerY || cached.radius !== radius) {
      cached = { mask, x: centerX, y: centerY, radius, visible: visibleCells(mask.walls, width, height, centerX, centerY, radius) };
      visibilityCache.set(light, cached);
    }
    return { light, visible: cached.visible };
  });
  for (const token of $("#tokens-layer").children) {
    const player = state.players.find((entry) => entry.id === token.dataset.id);
    if (!dark || !player || player.type === "player") { token.hidden = false; continue; }
    const x = Math.floor(player.x * scaleX);
    const y = Math.floor(player.y * scaleY);
    token.hidden = x < 0 || x >= width || y < 0 || y >= height || !sources.some(({ light, visible }) => lightReaches(light, player.x, player.y, map.grid.size) && (!visible || visible[y * width + x]));
  }
  if (!dark) return;
  for (const { light, visible } of sources) {
    const shortRadius = map.grid.size * 3;
    const longRadius = map.grid.size * 6;
    const reach = light.light === "none" || !light.light ? shortRadius : longRadius;
    const direction = light.facing ?? -Math.PI / 2;
    const facingX = Math.cos(direction);
    const facingY = Math.sin(direction);
    const minX = Math.max(0, Math.floor((light.x - reach) * scaleX));
    const maxX = Math.min(width - 1, Math.ceil((light.x + reach) * scaleX));
    const minY = Math.max(0, Math.floor((light.y - reach) * scaleY));
    const maxY = Math.min(height - 1, Math.ceil((light.y + reach) * scaleY));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (visible && !visible[y * width + x]) continue;
        const worldX = (x + 0.5) / scaleX;
        const worldY = (y + 0.5) / scaleY;
        const dx = light.x - worldX;
        const dy = light.y - worldY;
        const distanceSquared = dx * dx + dy * dy;
        const forward = -dx * facingX - dy * facingY;
        const inCone = light.light === "flashlight" && forward >= 0 && forward * forward >= distanceSquared / 2;
        const radius = light.light === "torch" || inCone ? longRadius : shortRadius;
        if (distanceSquared > radius * radius) continue;
        const distance = Math.sqrt(distanceSquared);
        const fade = Math.min(1, Math.max(0, (radius - distance) / (map.grid.size * 0.5)));
        let relief = 1;
        if (normals) {
          const i = (y * width + x) * 3;
          const z = map.grid.size * 3;
          const dot = (normals[i] * dx + normals[i + 1] * dy + normals[i + 2] * z) / Math.hypot(dx, dy, z);
          relief = 0.65 + 0.35 * Math.max(0, dot);
        }
        const alpha = Math.round(235 * (1 - 0.86 * fade * relief));
        const index = (y * width + x) * 4 + 3;
        overlay.data[index] = Math.min(overlay.data[index], alpha);
      }
    }
  }
  context.putImageData(overlay, 0, 0);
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
  $("#toggle-darkness").classList.toggle("active", Boolean(map.isDark));
  $("#toggle-darkness").setAttribute("aria-pressed", String(Boolean(map.isDark)));
  $("#map-title").textContent = map.name;
  $("#session-name").textContent = state.name;
  $("#empty-state").hidden = Boolean(map.image || state.players.some((player) => player.mapId === map.id));
  scheduleCoordinates();
  scheduleLighting();
}
function renderPlayers() {
  const layer = $("#tokens-layer");
  layer.replaceChildren();
  const map = currentMap();
  const players = state.players.filter((player) => player.mapId === map.id);
  $("#empty-state").hidden = Boolean(map.image || players.length);
  for (const player of players) {
    const token = document.createElement("div");
    token.className = `token${player.isDead ? " dead" : ""}`;
    token.hidden = Boolean(map.isDark && player.type !== "player");
    token.dataset.id = player.id;
    token.style.left = `${player.x}px`;
    token.style.top = `${player.y}px`;
    token.tabIndex = 0;
    token.setAttribute("role", "button");
    const lightDescription = player.type === "player" && player.light === "torch" ? ", com tocha" : player.type === "player" && player.light === "flashlight" ? ", com lanterna" : "";
    token.setAttribute("aria-label", `${player.name}${player.isDead ? ", morto" : ""}${lightDescription}. Pressione Enter para editar, ocultar ou gerenciar condições.`);
    const avatar = player.image ? `<img src="${player.image}" alt="">` : player.type === "enemy" ? svg("skull") : `<span class="token-placeholder${player.type === "npc" ? " npc" : ""}">${player.type === "npc" ? "NPC" : escapeHtml(player.name.charAt(0).toUpperCase())}</span>`;
    const lightLabel = player.type === "player" && player.light === "torch" ? "TOCHA" : player.type === "player" && player.light === "flashlight" ? "LANTERNA" : "";
    token.innerHTML = `${avatar}${player.isDead ? '<span class="token-dead-label" aria-hidden="true">DEAD</span>' : ""}${lightLabel ? `<span class="token-light-label">${lightLabel}</span>` : ""}<span class="token-name">${escapeHtml(player.name)}</span>`;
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
  scheduleLighting();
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
  const light = player.light || "none";
  const lightControl = player.type === "player" ? `<label class="menu-light-label" for="menu-light">Fonte de luz</label><select class="menu-light" id="menu-light"><option value="none"${light === "none" ? " selected" : ""}>Nenhuma</option><option value="torch"${light === "torch" ? " selected" : ""}>Tocha</option><option value="flashlight"${light === "flashlight" ? " selected" : ""}>Lanterna</option></select>` : "";
  menu.innerHTML = `<div class="menu-heading">${escapeHtml(player.name)}</div><div class="menu-actions"><button type="button" class="menu-edit">Editar</button><button type="button" class="menu-hide">Ocultar token</button></div><div class="menu-actions"><button type="button" class="menu-dead" aria-pressed="${Boolean(player.isDead)}">Morto</button></div>${lightControl}<p class="menu-subtitle">Selecione as condições do personagem.</p><div class="condition-list">${CONDITIONS.map(([name, color]) => `<label class="condition-option"><input type="checkbox" value="${escapeHtml(name)}" ${player.conditions.includes(name) ? "checked" : ""}><span class="condition-dot" style="background:${color}"></span>${escapeHtml(name)}</label>`).join("")}</div><button class="menu-delete">${svg("trash")} Excluir participante da sessão</button>`;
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
  delete player.hiddenMapId;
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
  if (player.mapId !== null) player.hiddenMapId = player.mapId;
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
  const player = { id: uid(), name, image, type, mapId: map.id, x: position.x, y: position.y, conditions: [], isDead: false };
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
function closeQuickHidden() {
  $("#quick-hidden").hidden = true;
  $("#open-hidden").setAttribute("aria-expanded", "false");
  $("#open-hidden").classList.remove("active");
}
function closeWallPanel() {
  if ($("#wall-panel").hidden) return;
  if (pointerAction?.type === "walls") {
    pointerAction = null;
    wallStroke = null;
    scheduleSave();
  }
  $("#wall-panel").hidden = true;
  $("#open-walls").setAttribute("aria-expanded", "false");
  $("#open-walls").classList.remove("active");
  viewport.classList.remove("editing-walls");
  scheduleLighting();
}
function renderQuickHidden() {
  const hidden = state.players.filter((player) => player.mapId === null && !state.initiative.some((item) => item.playerId === player.id));
  $("#quick-hidden").innerHTML = `<div class="quick-maps-heading">TOKENS OCULTOS</div>${hidden.length ? hidden.map((player) => `<button type="button" class="quick-map-option" data-player-id="${player.id}">${svg("hidden")}<span>${escapeHtml(Array.from(player.name).slice(0, 2).join(""))}...</span></button>`).join("") : '<p class="quick-hidden-empty">Nenhum token oculto.</p>'}`;
}
function refreshWorkspace() {
  menu.hidden = true;
  closeQuickMaps();
  closeQuickHidden();
  closeWallPanel();
  renderMap();
  renderPlayers();
  renderInitiative();
  renderOrganizer();
  fitMap();
}
$("#open-maps").addEventListener("click", () => {
  const list = $("#quick-maps");
  if (!list.hidden) { closeQuickMaps(); return; }
  closeQuickHidden();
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
$("#open-hidden").addEventListener("click", () => {
  const list = $("#quick-hidden");
  if (!list.hidden) { closeQuickHidden(); return; }
  closeQuickMaps();
  menu.hidden = true;
  renderQuickHidden();
  list.hidden = false;
  $("#open-hidden").setAttribute("aria-expanded", "true");
  $("#open-hidden").classList.add("active");
});
$("#quick-hidden").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-player-id]");
  if (!button) return;
  const player = state.players.find((entry) => entry.id === button.dataset.playerId && entry.mapId === null && !state.initiative.some((item) => item.playerId === entry.id));
  if (!player) { notify("Token oculto não encontrado."); return; }
  const map = currentMap();
  if (player.hiddenMapId === map.id) {
    player.mapId = map.id;
    delete player.hiddenMapId;
  } else {
    movePlayerToMap(player, map);
  }
  ensureInitiative(player);
  renderMap();
  renderPlayers();
  renderInitiative();
  renderOrganizer();
  renderQuickHidden();
  scheduleSave();
  $("#open-hidden").focus();
});
$("#open-walls").addEventListener("click", () => {
  if (!$("#wall-panel").hidden) { closeWallPanel(); return; }
  closeQuickMaps();
  closeQuickHidden();
  menu.hidden = true;
  const map = currentMap();
  $("#wall-auto").checked = map.wallAuto !== false;
  $("#wall-sensitivity").value = map.wallSensitivity ?? 50;
  $("#wall-sensitivity").disabled = !$("#wall-auto").checked;
  $("#wall-sensitivity-value").textContent = $("#wall-sensitivity").value;
  $("#wall-panel").hidden = false;
  $("#open-walls").setAttribute("aria-expanded", "true");
  $("#open-walls").classList.add("active");
  viewport.classList.add("editing-walls");
  scheduleLighting();
});
$("#wall-auto").addEventListener("change", (event) => {
  currentMap().wallAuto = event.target.checked;
  $("#wall-sensitivity").disabled = !event.target.checked;
  wallMaskCache = null;
  scheduleLighting();
  scheduleSave();
});
$("#wall-sensitivity").addEventListener("input", (event) => {
  currentMap().wallSensitivity = event.target.valueAsNumber;
  $("#wall-sensitivity-value").textContent = event.target.value;
  wallMaskCache = null;
  scheduleLighting();
  scheduleSave();
});
for (const tool of ["add", "erase"]) {
  $(`#wall-${tool}`).addEventListener("click", () => {
    wallTool = tool;
    $("#wall-add").setAttribute("aria-pressed", String(tool === "add"));
    $("#wall-erase").setAttribute("aria-pressed", String(tool === "erase"));
  });
}
$("#wall-done").addEventListener("click", () => { closeWallPanel(); $("#open-walls").focus(); });
document.addEventListener("pointerdown", (event) => {
  if (!$("#quick-maps").hidden && !event.target.closest("#quick-maps, #open-maps")) closeQuickMaps();
  if (!$("#quick-hidden").hidden && !event.target.closest("#quick-hidden, #open-hidden")) closeQuickHidden();
  if (!$("#wall-panel").hidden && !event.target.closest("#wall-panel, #open-walls, #viewport")) closeWallPanel();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#quick-maps").hidden) {
    closeQuickMaps();
    $("#open-maps").focus();
  }
  if (event.key === "Escape" && !$("#quick-hidden").hidden) {
    closeQuickHidden();
    $("#open-hidden").focus();
  }
  if (event.key === "Escape" && !$("#wall-panel").hidden) {
    closeWallPanel();
    $("#open-walls").focus();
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
    check(map.isDark === undefined || typeof map.isDark === "boolean", "Configuração de escuridão inválida.");
    check(map.wallAuto === undefined || typeof map.wallAuto === "boolean", "Detecção de paredes inválida.");
    check(map.wallSensitivity === undefined || (Number.isInteger(map.wallSensitivity) && map.wallSensitivity >= 0 && map.wallSensitivity <= 100), "Sensibilidade de paredes inválida.");
    check(map.wallEdits === undefined || Array.isArray(map.wallEdits), "Paredes inválidas.");
    const wallEdits = (map.wallEdits || []).map((edit) => {
      check(object(edit) && ["add", "erase"].includes(edit.mode) && Number.isFinite(edit.radius) && edit.radius > 0 && edit.radius <= Math.max(map.width, map.height) && Array.isArray(edit.points) && edit.points.length > 0, "Edição de parede inválida.");
      const points = edit.points.map((point) => {
        check(object(point) && Number.isFinite(point.x) && point.x >= 0 && point.x <= map.width && Number.isFinite(point.y) && point.y >= 0 && point.y <= map.height, "Posição de parede inválida.");
        return { x: point.x, y: point.y };
      });
      return { mode: edit.mode, radius: edit.radius, points };
    });
    mapIds.add(map.id);
    if (map.image) images.add(map.image);
    return { id: map.id, name: map.name, image: map.image, width: map.width, height: map.height, grid: { enabled: map.grid.enabled, size: map.grid.size }, isDark: map.isDark === true, wallAuto: map.wallAuto !== false, wallSensitivity: map.wallSensitivity ?? 50, wallEdits };
  });
  check(mapIds.has(source.activeMapId), "Mapa atual não encontrado.");
  const players = source.players.map((player) => {
    check(object(player) && validId(player.id) && !playerIds.has(player.id) && validName(player.name) && validType(player.type), "Participante inválido ou duplicado.");
    check(validImage(player.image) && (player.mapId === null || mapIds.has(player.mapId)) && Number.isFinite(player.x) && Number.isFinite(player.y), "Imagem ou posição de participante inválida.");
    check(player.hiddenMapId === undefined || (player.mapId === null && mapIds.has(player.hiddenMapId)), "Mapa de participante oculto inválido.");
    check(player.isDead === undefined || typeof player.isDead === "boolean", "Estado de participante inválido.");
    check(player.light === undefined || ["none", "torch", "flashlight"].includes(player.light), "Fonte de luz inválida.");
    check(player.facing === undefined || (Number.isFinite(player.facing) && player.facing >= -Math.PI && player.facing <= Math.PI), "Direção de participante inválida.");
    check(Array.isArray(player.conditions) && player.conditions.every((condition) => CONDITIONS.some(([name]) => name === condition)) && new Set(player.conditions).size === player.conditions.length, "Condições de participante inválidas.");
    playerIds.add(player.id);
    if (player.image) images.add(player.image);
    return { id: player.id, name: player.name, type: player.type, image: player.image, mapId: player.mapId, x: player.x, y: player.y, conditions: [...player.conditions], isDead: player.isDead === true, light: player.light || "none", facing: player.facing ?? -Math.PI / 2, ...(player.hiddenMapId !== undefined ? { hiddenMapId: player.hiddenMapId } : {}) };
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
    state.players.filter((player) => player.hiddenMapId === map.id).forEach((player) => { delete player.hiddenMapId; });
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
$("#toggle-darkness").addEventListener("click", () => {
  currentMap().isDark = !currentMap().isDark;
  renderMap();
  renderPlayers();
  scheduleSave();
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
    session.players.filter((player) => player.mapId === map.id || player.hiddenMapId === map.id).forEach((player) => { player.x = player.x / oldWidth * map.width; player.y = player.y / oldHeight * map.height; });
    (map.wallEdits || []).forEach((edit) => {
      edit.radius = Math.min(Math.max(map.width, map.height), edit.radius * map.width / oldWidth);
      edit.points.forEach((point) => { point.x = point.x / oldWidth * map.width; point.y = point.y / oldHeight * map.height; });
    });
    wallMaskCache = null;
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
$("#settings-button").addEventListener("click", () => $("#settings-dialog").showModal());
$("#theme-colors").addEventListener("click", (event) => {
  const button = event.target.closest(".theme-color");
  if (!button) return;
  const themeName = applyTheme(button.dataset.theme);
  try {
    localStorage.setItem(THEME_KEY, themeName);
  } catch {
    notify("Não foi possível salvar a preferência de cor.");
    return;
  }
  notify("Cor secundária atualizada.");
});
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
function wallPoint(event) {
  const rect = viewport.getBoundingClientRect();
  const map = currentMap();
  return {
    x: Math.max(0, Math.min(map.width, (event.clientX - rect.left - view.x) / view.scale)),
    y: Math.max(0, Math.min(map.height, (event.clientY - rect.top - view.y) / view.scale))
  };
}
viewport.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  menu.hidden = true;
  if (!$("#wall-panel").hidden) {
    const map = currentMap();
    wallStroke = { mode: wallTool, radius: Math.min(Math.max(map.width, map.height), Math.max(3, map.grid.size * 0.15)), points: [wallPoint(event)] };
    if (!map.wallEdits) map.wallEdits = [];
    map.wallEdits.push(wallStroke);
    wallMaskCache = null;
    pointerAction = { type: "walls" };
    viewport.setPointerCapture(event.pointerId);
    scheduleLighting();
    return;
  }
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
  if (pointerAction.type === "walls") {
    const point = wallPoint(event);
    const last = wallStroke.points[wallStroke.points.length - 1];
    if (Math.hypot(point.x - last.x, point.y - last.y) >= wallStroke.radius / 3) {
      wallStroke.points.push(point);
      wallMaskCache = null;
      scheduleLighting();
    }
    return;
  }
  const dx = event.clientX - pointerAction.startX;
  const dy = event.clientY - pointerAction.startY;
  if (pointerAction.type === "pan") {
    view.x = pointerAction.x + dx;
    view.y = pointerAction.y + dy;
    applyView();
  } else {
    const player = state.players.find((entry) => entry.id === pointerAction.id);
    if (!player) return;
    const oldX = player.x;
    const oldY = player.y;
    player.x = Math.max(0, Math.min(currentMap().width, pointerAction.x + dx / view.scale));
    player.y = Math.max(0, Math.min(currentMap().height, pointerAction.y + dy / view.scale));
    pointerAction.moved ||= Math.abs(dx) + Math.abs(dy) > 2;
    if (pointerAction.moved && (player.x !== oldX || player.y !== oldY)) player.facing = Math.atan2(player.y - oldY, player.x - oldX);
    const token = document.querySelector(`.token[data-id="${player.id}"]`);
    token.style.left = `${player.x}px`;
    token.style.top = `${player.y}px`;
    scheduleLighting();
  }
});
function finishPointer(event) {
  if (pointerAction?.type === "walls") {
    wallStroke = null;
    scheduleSave();
  } else if (pointerAction?.type === "token" && pointerAction.moved) scheduleSave();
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
  const player = state.players.find((entry) => entry.id === menu.dataset.id);
  if (!player) return;
  if (event.target.classList.contains("menu-light")) {
    if (!["none", "torch", "flashlight"].includes(event.target.value)) return;
    player.light = event.target.value;
    renderPlayers();
    scheduleSave();
    return;
  }
  if (event.target.type !== "checkbox") return;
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
  const deadButton = event.target.closest(".menu-dead");
  if (deadButton) {
    player.isDead = !player.isDead;
    deadButton.setAttribute("aria-pressed", String(player.isDead));
    renderPlayers();
    scheduleSave();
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
  } else scheduleCoordinates();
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
loadTheme();
init();
