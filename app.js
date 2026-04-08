const API_BASE = 'https://statsapi.mlb.com/api/v1';
const REGULAR_SEASON_GAME_TYPE = 'R';
const STORAGE_KEYS = {
  favorites: 'mlb-edge-favorites',
  contrast: 'mlb-edge-contrast',
  font: 'mlb-edge-font-size',
};

const state = {
  teams: [],
  players: [],
  sort: { key: 'projPrimary', dir: 'desc' },
  selectedTeam: '',
  selectedSeason: String(new Date().getFullYear()),
  view: 'hitting',
  projectionMode: 'next',
  search: '',
  favoritesOnly: false,
  favorites: new Set(JSON.parse(localStorage.getItem(STORAGE_KEYS.favorites) || '[]')),
};

const elements = {
  seasonSelect: document.getElementById('seasonSelect'),
  teamSelect: document.getElementById('teamSelect'),
  viewSelect: document.getElementById('viewSelect'),
  projectionMode: document.getElementById('projectionMode'),
  searchInput: document.getElementById('searchInput'),
  favoritesOnly: document.getElementById('favoritesOnly'),
  refreshBtn: document.getElementById('refreshBtn'),
  status: document.getElementById('status'),
  tableHead: document.querySelector('#statsTable thead'),
  tableBody: document.querySelector('#statsTable tbody'),
  tableMeta: document.getElementById('tableMeta'),
  playerDialog: document.getElementById('playerDialog'),
  playerDetail: document.getElementById('playerDetail'),
  playerTemplate: document.getElementById('playerTemplate'),
  themeToggle: document.getElementById('themeToggle'),
  fontRange: document.getElementById('fontRange'),
};

const battingColumns = [
  ['favorite', '★'],
  ['name', 'Player'],
  ['pos', 'Pos'],
  ['avg', 'AVG'],
  ['obp', 'OBP'],
  ['slg', 'SLG'],
  ['ops', 'OPS'],
  ['hr', 'HR'],
  ['rbi', 'RBI'],
  ['sb', 'SB'],
  ['projPrimary', 'Proj Hits'],
  ['projSecondary', 'Proj Total Bases'],
  ['projTertiary', 'Proj HR'],
];

const pitchingColumns = [
  ['favorite', '★'],
  ['name', 'Player'],
  ['pos', 'Role'],
  ['era', 'ERA'],
  ['whip', 'WHIP'],
  ['k9', 'K/9'],
  ['bb9', 'BB/9'],
  ['so', 'SO'],
  ['ip', 'IP'],
  ['saves', 'SV'],
  ['projPrimary', 'Proj Ks'],
  ['projSecondary', 'Proj Outs'],
  ['projTertiary', 'Proj ER'],
];

boot();

async function boot() {
  buildSeasonOptions();
  applySavedAppearance();
  bindEvents();
  await loadTeams();
}

function buildSeasonOptions() {
  const thisYear = new Date().getFullYear();
  for (let year = thisYear; year >= thisYear - 5; year -= 1) {
    const option = document.createElement('option');
    option.value = String(year);
    option.textContent = String(year);
    elements.seasonSelect.appendChild(option);
  }
  elements.seasonSelect.value = state.selectedSeason;
}

function applySavedAppearance() {
  const contrast = localStorage.getItem(STORAGE_KEYS.contrast) === 'on';
  document.body.classList.toggle('high-contrast', contrast);
  const font = localStorage.getItem(STORAGE_KEYS.font) || '17';
  document.documentElement.style.setProperty('--font-size', `${font}px`);
  elements.fontRange.value = font;
}

function bindEvents() {
  elements.teamSelect.addEventListener('change', async (e) => {
    state.selectedTeam = e.target.value;
    await loadPlayers();
  });
  elements.seasonSelect.addEventListener('change', async (e) => {
    state.selectedSeason = e.target.value;
    await loadPlayers();
  });
  elements.viewSelect.addEventListener('change', () => {
    state.view = elements.viewSelect.value;
    renderTable();
  });
  elements.projectionMode.addEventListener('change', () => {
    state.projectionMode = elements.projectionMode.value;
    recomputeDerivedFields();
    renderTable();
  });
  elements.searchInput.addEventListener('input', () => {
    state.search = elements.searchInput.value.trim().toLowerCase();
    renderTable();
  });
  elements.favoritesOnly.addEventListener('change', () => {
    state.favoritesOnly = elements.favoritesOnly.value === 'yes';
    renderTable();
  });
  elements.refreshBtn.addEventListener('click', loadPlayers);
  elements.themeToggle.addEventListener('click', () => {
    const next = !document.body.classList.contains('high-contrast');
    document.body.classList.toggle('high-contrast', next);
    localStorage.setItem(STORAGE_KEYS.contrast, next ? 'on' : 'off');
  });
  elements.fontRange.addEventListener('input', () => {
    document.documentElement.style.setProperty('--font-size', `${elements.fontRange.value}px`);
    localStorage.setItem(STORAGE_KEYS.font, elements.fontRange.value);
  });
}

async function loadTeams() {
  setStatus('Loading MLB teams…');
  try {
    const data = await fetchJson(`${API_BASE}/teams?sportId=1`);
    state.teams = (data.teams || [])
      .filter((team) => team.active)
      .sort((a, b) => a.name.localeCompare(b.name));

    elements.teamSelect.innerHTML = state.teams
      .map((team) => `<option value="${team.id}">${escapeHtml(team.name)}</option>`)
      .join('');

    const saved = state.selectedTeam || String(state.teams[0]?.id || '');
    elements.teamSelect.value = saved;
    state.selectedTeam = saved;
    await loadPlayers();
  } catch (error) {
    console.error(error);
    setStatus('Could not load teams. Check your internet connection and try Refresh Data.');
  }
}

async function loadPlayers() {
  if (!state.selectedTeam) return;
  setStatus('Loading roster and player stats…');
  elements.tableBody.innerHTML = '';
  try {
    const team = state.teams.find((item) => String(item.id) === String(state.selectedTeam));
    const rosterData = await fetchJson(`${API_BASE}/teams/${state.selectedTeam}/roster?season=${state.selectedSeason}`);
    const roster = rosterData.roster || [];

    const people = await Promise.all(
      roster.map(async (entry) => {
        const playerId = entry.person.id;
        const [seasonData, yearByYearData, careerData] = await Promise.all([
          fetchJson(`${API_BASE}/people/${playerId}/stats?stats=season&group=hitting,pitching&sportIds=1&season=${state.selectedSeason}&gameType=${REGULAR_SEASON_GAME_TYPE}`),
          fetchJson(`${API_BASE}/people/${playerId}/stats?stats=yearByYear&group=hitting,pitching&sportIds=1&gameType=${REGULAR_SEASON_GAME_TYPE}`),
          fetchJson(`${API_BASE}/people/${playerId}/stats?stats=career&group=hitting,pitching&sportIds=1&gameType=${REGULAR_SEASON_GAME_TYPE}`),
        ]);
        return normalizePlayer(entry, seasonData, yearByYearData, careerData, team?.name || '');
      })
    );

    state.players = people.filter(Boolean);
    recomputeDerivedFields();
    renderTable();
    setStatus(`Loaded ${state.players.length} players for ${team?.name || 'selected team'}.`);
  } catch (error) {
    console.error(error);
    setStatus('Could not load player stats. MLB data service may be busy, or your connection may have dropped.');
  }
}

function normalizePlayer(entry, seasonData, yearByYearData, careerData, teamName) {
  const seasonGroups = indexStatGroups(seasonData.stats || []);
  const yearGroups = indexYearByYear(yearByYearData.stats || []);
  const careerGroups = indexStatGroups(careerData.stats || []);
  const name = entry.person.fullName;
  const id = String(entry.person.id);
  const role = entry.position?.abbreviation || entry.position?.code || '—';
  const currentHit = seasonGroups.hitting?.stats || {};
  const currentPitch = seasonGroups.pitching?.stats || {};
  const prevHit = findPreviousSeason(yearGroups.hitting, state.selectedSeason)?.stats || {};
  const prevPitch = findPreviousSeason(yearGroups.pitching, state.selectedSeason)?.stats || {};
  const careerHit = careerGroups.hitting?.stats || {};
  const careerPitch = careerGroups.pitching?.stats || {};
  const isPitcher = role === 'P' || role === 'SP' || role === 'RP' || Number(currentPitch.inningsPitched || 0) > 0;
  const isHitter = Number(currentHit.atBats || 0) > 0 || ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'OF', 'DH'].includes(role);

  return {
    id,
    name,
    teamName,
    pos: role,
    isPitcher,
    isHitter,
    season: {
      hitting: currentHit,
      pitching: currentPitch,
    },
    previous: {
      hitting: prevHit,
      pitching: prevPitch,
    },
    career: {
      hitting: careerHit,
      pitching: careerPitch,
    },
    projections: {},
  };
}

function indexStatGroups(statsArray) {
  return Object.fromEntries(statsArray.map((item) => [item.group?.displayName?.toLowerCase(), item]));
}

function indexYearByYear(statsArray) {
  const grouped = {};
  for (const item of statsArray) {
    const key = item.group?.displayName?.toLowerCase();
    grouped[key] = grouped[key] || [];
    grouped[key].push(item);
  }
  return grouped;
}

function findPreviousSeason(items = [], selectedSeason) {
  const target = Number(selectedSeason) - 1;
  return items.find((item) => Number(item.season) === target) || items[0] || null;
}

function recomputeDerivedFields() {
  state.players.forEach((player) => {
    const batting = computeHittingProjection(player);
    const pitching = computePitchingProjection(player);
    player.projections = { batting, pitching };

    if (player.isHitter) {
      Object.assign(player, deriveBattingRow(player, batting));
    }
    if (player.isPitcher) {
      Object.assign(player, derivePitchingRow(player, pitching));
    }
  });
}

function computeHittingProjection(player) {
  const current = player.season.hitting;
  const previous = player.previous.hitting;
  const career = player.career.hitting;
  const currentGames = toNum(current.gamesPlayed);
  const previousGames = Math.max(toNum(previous.gamesPlayed), 1);
  const careerGames = Math.max(toNum(career.gamesPlayed), 1);
  const blend = (cur, prev, car) => 0.55 * perGame(cur, currentGames) + 0.30 * perGame(prev, previousGames) + 0.15 * perGame(car, careerGames);
  const usageBoost = currentGames >= 10 ? 1.06 : 0.95;

  const next = {
    hits: round2(blend(current.hits, previous.hits, career.hits) * usageBoost),
    totalBases: round2(blend(current.totalBases, previous.totalBases, career.totalBases) * usageBoost),
    hr: round2(blend(current.homeRuns, previous.homeRuns, career.homeRuns) * usageBoost),
    rbi: round2(blend(current.rbi, previous.rbi, career.rbi) * usageBoost),
    runs: round2(blend(current.runs, previous.runs, career.runs) * usageBoost),
    strikeouts: round2(blend(current.strikeOuts, previous.strikeOuts, career.strikeOuts)),
  };

  const seasonLength = 162;
  const gamesRemaining = Math.max(seasonLength - currentGames, 0);
  const ros = {
    hits: Math.round(next.hits * gamesRemaining),
    totalBases: Math.round(next.totalBases * gamesRemaining),
    hr: Math.round(next.hr * gamesRemaining),
    rbi: Math.round(next.rbi * gamesRemaining),
    runs: Math.round(next.runs * gamesRemaining),
    strikeouts: Math.round(next.strikeouts * gamesRemaining),
  };

  return { next, ros };
}

function computePitchingProjection(player) {
  const current = player.season.pitching;
  const previous = player.previous.pitching;
  const career = player.career.pitching;
  const currentGames = Math.max(toNum(current.gamesPlayed), 1);
  const previousGames = Math.max(toNum(previous.gamesPlayed), 1);
  const careerGames = Math.max(toNum(career.gamesPlayed), 1);
  const blend = (cur, prev, car) => 0.55 * perGame(cur, currentGames) + 0.30 * perGame(prev, previousGames) + 0.15 * perGame(car, careerGames);
  const outsFromIp = (ip) => inningsToOuts(ip);

  const next = {
    strikeouts: round2(blend(current.strikeOuts, previous.strikeOuts, career.strikeOuts)),
    outs: round2(0.55 * perGame(outsFromIp(current.inningsPitched), currentGames) + 0.30 * perGame(outsFromIp(previous.inningsPitched), previousGames) + 0.15 * perGame(outsFromIp(career.inningsPitched), careerGames)),
    earnedRuns: round2(blend(current.earnedRuns, previous.earnedRuns, career.earnedRuns)),
    walks: round2(blend(current.baseOnBalls, previous.baseOnBalls, career.baseOnBalls)),
  };

  const seasonLength = 162;
  const gamesRemaining = Math.max(seasonLength - toNum(current.gamesPlayed), 0);
  const ros = {
    strikeouts: Math.round(next.strikeouts * gamesRemaining),
    outs: Math.round(next.outs * gamesRemaining),
    earnedRuns: Math.round(next.earnedRuns * gamesRemaining),
    walks: Math.round(next.walks * gamesRemaining),
  };

  return { next, ros };
}

function deriveBattingRow(player, battingProj) {
  const s = player.season.hitting;
  const mode = state.projectionMode;
  return {
    avg: safeRate(s.avg),
    obp: safeRate(s.obp),
    slg: safeRate(s.slg),
    ops: safeRate(s.ops),
    hr: toNum(s.homeRuns),
    rbi: toNum(s.rbi),
    sb: toNum(s.stolenBases),
    projPrimary: mode === 'next' ? battingProj.next.hits : battingProj.ros.hits,
    projSecondary: mode === 'next' ? battingProj.next.totalBases : battingProj.ros.totalBases,
    projTertiary: mode === 'next' ? battingProj.next.hr : battingProj.ros.hr,
  };
}

function derivePitchingRow(player, pitchingProj) {
  const s = player.season.pitching;
  const mode = state.projectionMode;
  return {
    era: safeRate(s.era),
    whip: safeRate(s.whip),
    k9: safeRate(s.strikeoutsPer9Inn),
    bb9: safeRate(s.walksPer9Inn),
    so: toNum(s.strikeOuts),
    ip: s.inningsPitched || '0.0',
    saves: toNum(s.saves),
    projPrimary: mode === 'next' ? pitchingProj.next.strikeouts : pitchingProj.ros.strikeouts,
    projSecondary: mode === 'next' ? pitchingProj.next.outs : pitchingProj.ros.outs,
    projTertiary: mode === 'next' ? pitchingProj.next.earnedRuns : pitchingProj.ros.earnedRuns,
  };
}

function renderTable() {
  const columns = state.view === 'hitting' ? battingColumns : pitchingColumns;
  const rows = getFilteredPlayers();
  const sorted = [...rows].sort((a, b) => compareRows(a, b, state.sort.key, state.sort.dir));

  elements.tableHead.innerHTML = `<tr>${columns.map(([key, label]) => `<th>${renderHeadCell(key, label)}</th>`).join('')}</tr>`;
  elements.tableBody.innerHTML = sorted.length
    ? sorted.map((player) => renderRow(player, columns)).join('')
    : `<tr><td colspan="${columns.length}">No players match the current filters.</td></tr>`;

  elements.tableMeta.textContent = `${sorted.length} players shown • ${state.view === 'hitting' ? 'batting board' : 'pitching board'} • ${state.projectionMode === 'next' ? 'next game estimates' : 'rest-of-season pace'}`;

  bindTableRowEvents();
}

function getFilteredPlayers() {
  return state.players.filter((player) => {
    const relevant = state.view === 'hitting' ? player.isHitter : player.isPitcher;
    const matchesSearch = !state.search || player.name.toLowerCase().includes(state.search);
    const inFavorites = !state.favoritesOnly || state.favorites.has(player.id);
    return relevant && matchesSearch && inFavorites;
  });
}

function renderHeadCell(key, label) {
  if (key === 'favorite') return label;
  const active = state.sort.key === key;
  const arrow = active ? (state.sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
  return `<button data-sort="${key}">${label}${arrow}</button>`;
}

function renderRow(player, columns) {
  const favorite = state.favorites.has(player.id) ? '★' : '☆';
  const cells = columns.map(([key]) => {
    if (key === 'favorite') return `<td><button class="star-btn" data-favorite="${player.id}" aria-label="Toggle favorite for ${escapeHtml(player.name)}">${favorite}</button></td>`;
    if (key === 'name') return `<td><button class="player-btn" data-player="${player.id}">${escapeHtml(player.name)}</button></td>`;
    return `<td>${escapeHtml(String(player[key] ?? '—'))}</td>`;
  });
  return `<tr>${cells.join('')}</tr>`;
}

function bindTableRowEvents() {
  elements.tableHead.querySelectorAll('[data-sort]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.sort;
      if (state.sort.key === key) {
        state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sort = { key, dir: 'desc' };
      }
      renderTable();
    });
  });

  elements.tableBody.querySelectorAll('[data-player]').forEach((button) => {
    button.addEventListener('click', () => showPlayerDetail(button.dataset.player));
  });

  document.querySelectorAll('[data-favorite]').forEach((button) => {
    button.addEventListener('click', () => toggleFavorite(button.dataset.favorite));
  });
}

function showPlayerDetail(playerId) {
  const player = state.players.find((item) => item.id === playerId);
  if (!player) return;
  const clone = elements.playerTemplate.content.cloneNode(true);
  clone.querySelector('.player-name').textContent = player.name;
  clone.querySelector('.player-meta').textContent = `${player.teamName} • ${player.pos} • ${state.selectedSeason}`;
  const favoriteBtn = clone.querySelector('.favorite-btn');
  favoriteBtn.textContent = state.favorites.has(player.id) ? 'Remove favorite' : 'Add favorite';
  favoriteBtn.addEventListener('click', () => {
    toggleFavorite(player.id);
    showPlayerDetail(player.id);
  });

  const currentSeason = clone.querySelector('.current-season');
  const projectionGrid = clone.querySelector('.projection-grid');
  const contextGrid = clone.querySelector('.context-grid');
  const modelNotes = clone.querySelector('.model-notes');

  if (state.view === 'hitting') {
    fillMiniGrid(currentSeason, [
      ['AVG', safeRate(player.season.hitting.avg)],
      ['OPS', safeRate(player.season.hitting.ops)],
      ['HR', toNum(player.season.hitting.homeRuns)],
      ['RBI', toNum(player.season.hitting.rbi)],
      ['Hits', toNum(player.season.hitting.hits)],
      ['Stolen Bases', toNum(player.season.hitting.stolenBases)],
    ]);
    fillMiniGrid(projectionGrid, [
      ['Next Hits', player.projections.batting.next.hits],
      ['Next Total Bases', player.projections.batting.next.totalBases],
      ['Next HR', player.projections.batting.next.hr],
      ['Next RBI', player.projections.batting.next.rbi],
      ['ROS Hits', player.projections.batting.ros.hits],
      ['ROS HR', player.projections.batting.ros.hr],
    ]);
    fillMiniGrid(contextGrid, [
      ['Games', toNum(player.season.hitting.gamesPlayed)],
      ['Prior AVG', safeRate(player.previous.hitting.avg)],
      ['Prior OPS', safeRate(player.previous.hitting.ops)],
      ['Career AVG', safeRate(player.career.hitting.avg)],
      ['Career OPS', safeRate(player.career.hitting.ops)],
      ['At Bats', toNum(player.season.hitting.atBats)],
    ]);
    modelNotes.textContent = 'Batting estimates blend current-season per-game output with prior-season and career baselines, then apply a small usage adjustment when the current season sample is at least 10 games.';
  } else {
    fillMiniGrid(currentSeason, [
      ['ERA', safeRate(player.season.pitching.era)],
      ['WHIP', safeRate(player.season.pitching.whip)],
      ['K/9', safeRate(player.season.pitching.strikeoutsPer9Inn)],
      ['BB/9', safeRate(player.season.pitching.walksPer9Inn)],
      ['SO', toNum(player.season.pitching.strikeOuts)],
      ['IP', player.season.pitching.inningsPitched || '0.0'],
    ]);
    fillMiniGrid(projectionGrid, [
      ['Next Ks', player.projections.pitching.next.strikeouts],
      ['Next Outs', player.projections.pitching.next.outs],
      ['Next ER', player.projections.pitching.next.earnedRuns],
      ['Next Walks', player.projections.pitching.next.walks],
      ['ROS Ks', player.projections.pitching.ros.strikeouts],
      ['ROS Outs', player.projections.pitching.ros.outs],
    ]);
    fillMiniGrid(contextGrid, [
      ['Games', toNum(player.season.pitching.gamesPlayed)],
      ['Prior ERA', safeRate(player.previous.pitching.era)],
      ['Prior WHIP', safeRate(player.previous.pitching.whip)],
      ['Career ERA', safeRate(player.career.pitching.era)],
      ['Career WHIP', safeRate(player.career.pitching.whip)],
      ['Saves', toNum(player.season.pitching.saves)],
    ]);
    modelNotes.textContent = 'Pitching estimates blend current-season strikeout, out, earned-run, and walk rates with prior-season and career baselines. Outs are derived from innings pitched.';
  }

  elements.playerDetail.innerHTML = '';
  elements.playerDetail.appendChild(clone);
  elements.playerDialog.showModal();
}

function fillMiniGrid(container, items) {
  container.innerHTML = items.map(([label, value]) => `<div class="mini-stat"><span>${escapeHtml(String(label))}</span><strong>${escapeHtml(String(value))}</strong></div>`).join('');
}

function toggleFavorite(playerId) {
  if (state.favorites.has(playerId)) state.favorites.delete(playerId);
  else state.favorites.add(playerId);
  localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify([...state.favorites]));
  renderTable();
}

function compareRows(a, b, key, dir) {
  const multiplier = dir === 'asc' ? 1 : -1;
  const aValue = a[key];
  const bValue = b[key];
  if (key === 'name' || key === 'pos') return multiplier * String(aValue).localeCompare(String(bValue));
  return multiplier * (toSortable(aValue) - toSortable(bValue));
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function toNum(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}
function safeRate(value) {
  return value && value !== '.---' ? value : '0.000';
}
function perGame(value, games) {
  return toNum(value) / Math.max(games, 1);
}
function round2(value) {
  return Math.round(value * 100) / 100;
}
function inningsToOuts(ip) {
  if (!ip) return 0;
  const [whole, fraction = '0'] = String(ip).split('.');
  return toNum(whole) * 3 + toNum(fraction);
}
function toSortable(value) {
  if (typeof value === 'string' && /^\d+\.\d+$/.test(value)) return Number(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  const num = Number(value);
  if (Number.isFinite(num)) return num;
  return String(value).toLowerCase().charCodeAt(0) || 0;
}
function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function setStatus(message) {
  elements.status.textContent = message;
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js').catch((error) => console.warn('Service worker registration failed', error));
  });
}
