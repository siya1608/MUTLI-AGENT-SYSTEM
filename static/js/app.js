(() => {
  const STORAGE_MISSIONS_KEY = 'midnight_missions_v1';
  const STORAGE_PROMPTS_KEY = 'midnight_prompts_v1';
  const SESSION_KEYS_STORAGE = 'midnight_session_keys_v1';

  function getSessionKeys() {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEYS_STORAGE) || '{}');
    } catch {
      return {};
    }
  }

  function getSavedPrompts() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_PROMPTS_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function getLocalMissions() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_MISSIONS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveLocalMissions(missions) {
    try {
      localStorage.setItem(STORAGE_MISSIONS_KEY, JSON.stringify((missions || []).slice(0, 30)));
    } catch {
      // ignore quota errors
    }
  }

  // ─── State ────────────────────────────────────────────────────────────────
  const state = {
    activeView: 'dashboard',
    isRunning: false,
    health: null,
    agents: [],
    missions: [],
    selectedMissionId: null,
    currentMission: {
      query: '',
      report: '',
      sources: [],
      logs: [],
      mode: 'live',
      model: '',
      startTime: 0,
      timerInterval: null,
    },
    logFilter: 'all',
    allLogs: [],
  };

  const BLUEPRINTS = [
    {
      id: 'deep-exec',
      title: 'Executive Deep Dive',
      badge: 'DEEP · 8+ SOURCES',
      color: 'indigo',
      description: 'Multi-vector semantic discovery with full BS4 scraping and strict inline citations for decision-grade briefings.',
      depth: 'deep',
      temperature: 0.15,
      enable_scraping: true,
      strict_citations: true,
      sampleQuery: 'Enterprise AI agent orchestration frameworks and production reliability benchmarks 2026',
    },
    {
      id: 'rapid-pulse',
      title: 'Rapid Market Pulse',
      badge: 'QUICK · FAST LATENCY',
      color: 'sky',
      description: 'Single-pass high-speed synthesis optimized for quick facts, release notes, and breaking developments.',
      depth: 'quick',
      temperature: 0.25,
      enable_scraping: false,
      strict_citations: true,
      sampleQuery: 'Latest breakthroughs in Solid-State EV Batteries and commercialization milestones',
    },
    {
      id: 'arch-audit',
      title: 'Technical Architecture Audit',
      badge: 'STANDARD · BALANCED',
      color: 'emerald',
      description: 'Balanced search + page extraction comparing specifications, throughput numbers, and system trade-offs.',
      depth: 'standard',
      temperature: 0.1,
      enable_scraping: true,
      strict_citations: true,
      sampleQuery: 'Model Context Protocol (MCP) vs Agent-to-Agent (A2A) protocol architecture and security',
    },
    {
      id: 'fact-check',
      title: 'Claim Verification & Triangulation',
      badge: 'DEEP · ZERO DRIFT',
      color: 'amber',
      description: 'Low-temperature verification pipeline enforcing strict multi-source cross-checking and discrepancy resolution.',
      depth: 'deep',
      temperature: 0.05,
      enable_scraping: true,
      strict_citations: true,
      sampleQuery: 'Quantum error correction logical qubit milestones across Google, IBM, and Quantinuum',
    },
  ];

  const NODE_META = {
    input: {
      title: 'Query Input Vector',
      desc: 'Accepts user objective, engine selection, depth budget, and temperature parameters.',
      badge: 'HTTP POST /api/research',
    },
    orchestrator: {
      title: 'Orchestrator-01',
      desc: 'Decomposes research objective into 1–3 focused, non-overlapping semantic search queries.',
      badge: 'RunnableLambda(orchestrate)',
    },
    researcher: {
      title: 'Researcher-A',
      desc: 'Coordinates Tavily semantic search and BeautifulSoup webpage extraction with URL deduplication.',
      badge: 'RunnableLambda(research)',
    },
    tavily: {
      title: 'tavily_search Tool',
      desc: 'Executes structured semantic web discovery and scores domain relevance.',
      badge: '@tool · Tavily API',
    },
    bs4: {
      title: 'scrape_webpage Tool',
      desc: 'Extracts clean article body text via BeautifulSoup4 up to 5,000 chars per key source.',
      badge: '@tool · BeautifulSoup4',
    },
    validator: {
      title: 'Validator-X',
      desc: 'Cross-references gathered snippets + scraped text and resolves conflicting claims.',
      badge: 'RunnableLambda(validate)',
    },
    synthesis: {
      title: 'Executive Synthesis Output',
      desc: 'Streams structured Markdown briefing with tables, insights, and citation ledger.',
      badge: 'SSE Streaming Output',
    },
  };

  // ─── DOM Helpers ──────────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);

  function showToast(message, type = 'info') {
    const container = $('toast-container');
    if (!container) return;
    const colors = {
      info: 'border-indigo-400/35 text-indigo-100',
      success: 'border-emerald-400/40 text-emerald-100',
      warn: 'border-amber-400/40 text-amber-100',
      error: 'border-rose-400/45 text-rose-100',
    };
    const toast = document.createElement('div');
    toast.className = `glass-bright px-4 py-2.5 rounded-2xl text-xs font-medium border ${colors[type] || colors.info} shadow-xl pointer-events-auto view-enter`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 3200);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateClock() {
    const el = $('live-time');
    if (el) el.textContent = new Date().toTimeString().split(' ')[0];
  }
  setInterval(updateClock, 1000);
  updateClock();

  // ─── Navigation & Mobile Sidebar ──────────────────────────────────────────
  const sidebar = $('sidebar');
  const mobileBackdrop = $('mobile-backdrop');

  function toggleMobileSidebar(open) {
    if (!sidebar || !mobileBackdrop) return;
    if (open) {
      sidebar.classList.remove('-translate-x-[115%]');
      mobileBackdrop.classList.remove('hidden');
    } else {
      sidebar.classList.add('-translate-x-[115%]');
      mobileBackdrop.classList.add('hidden');
    }
  }

  $('btn-open-sidebar')?.addEventListener('click', () => toggleMobileSidebar(true));
  $('btn-close-sidebar')?.addEventListener('click', () => toggleMobileSidebar(false));
  mobileBackdrop?.addEventListener('click', () => toggleMobileSidebar(false));

  function switchView(viewName) {
    state.activeView = viewName;
    const views = ['dashboard', 'agents', 'workflows', 'intelligence'];
    views.forEach((v) => {
      const el = $(`view-${v}`);
      const nav = $(`nav-${v}`);
      if (el) el.classList.toggle('hidden', v !== viewName);
      if (nav) nav.classList.toggle('nav-active', v === viewName);
    });
    toggleMobileSidebar(false);

    if (viewName === 'agents') renderAgentsStudio();
    if (viewName === 'workflows') renderBlueprints();
    if (viewName === 'intelligence') fetchMissions();
  }

  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // ─── Health & Settings ────────────────────────────────────────────────────
  async function fetchHealth() {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      state.health = data;

      const eng = data.engines || {};
      const stats = data.stats || {};

      // Sidebar readiness indicators
      const setDot = (id, ok) => {
        const dot = $(id);
        if (!dot) return;
        dot.className = `w-1.5 h-1.5 rounded-full ${ok ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-slate-600'}`;
      };
      setDot('dot-google', eng.google_configured);
      setDot('dot-openai', eng.openai_configured);
      setDot('dot-tavily', eng.tavily_configured);

      const modeBadge = $('sidebar-mode-badge');
      const engineLabel = $('sidebar-engine-label');
      if (eng.live_ready) {
        engineLabel.textContent = eng.google_configured ? 'Gemini Live Ready' : 'OpenAI Live Ready';
        modeBadge.textContent = 'LIVE';
        modeBadge.className = 'badge-complete px-2 py-0.5 rounded-full text-[10px] font-mono uppercase';
        $('hero-live-label').textContent = 'Live Neural Network · 14 Nodes';
      } else {
        engineLabel.textContent = 'Simulation Ready';
        modeBadge.textContent = 'SIM';
        modeBadge.className = 'badge-warn px-2 py-0.5 rounded-full text-[10px] font-mono uppercase';
        $('hero-live-label').textContent = 'Simulation Mode Ready · Configure Keys for Live Web';
      }

      // Hero metrics & Intelligence KPIs
      $('hero-metric-engine').textContent = eng.live_ready
        ? (eng.default_engine === 'gemini' ? 'Gemini 2.5' : 'GPT-4o-mini')
        : 'Simulation';
      $('hero-metric-missions').textContent = String(stats.missions_completed || 0);
      $('hero-metric-latency').textContent = `${((stats.avg_duration_ms || 1420) / 1000).toFixed(2)}s`;

      $('count-Orchestrator-01').textContent = (stats.tasks_routed || 1248).toLocaleString();
      $('count-Researcher-A').textContent = (stats.queries_executed || 3840).toLocaleString();
      $('count-Validator-X').textContent = (stats.verified_reports || 982).toLocaleString();
      $('nav-missions-count').textContent = String(stats.missions_completed || 0);

      $('kpi-missions').textContent = String(stats.missions_completed || 0);
      $('kpi-sources').textContent = String(stats.total_sources_analyzed || 0);
      $('kpi-latency').textContent = `${((stats.avg_duration_ms || 1420) / 1000).toFixed(2)}s`;
      $('kpi-engine').textContent = eng.live_ready ? eng.default_engine.toUpperCase() : 'SIMULATION';

      // Masked key status in Settings Modal
      const masked = data.masked_keys || {};
      $('status-google-text').textContent = masked.google ? `Configured (${masked.google})` : 'Not configured';
      $('status-google-text').className = masked.google ? 'text-emerald-300' : 'text-slate-400';
      $('status-openai-text').textContent = masked.openai ? `Configured (${masked.openai})` : 'Not configured';
      $('status-openai-text').className = masked.openai ? 'text-emerald-300' : 'text-slate-400';
      $('status-tavily-text').textContent = masked.tavily ? `Configured (${masked.tavily})` : 'Not configured';
      $('status-tavily-text').className = masked.tavily ? 'text-emerald-300' : 'text-slate-400';
    } catch (err) {
      console.error('Health check failed:', err);
    }
  }

  // ─── Agents Registry & Studio ─────────────────────────────────────────────
  async function fetchAgents() {
    try {
      const res = await fetch('/api/agents');
      const data = await res.json();
      state.agents = data.agents || [];
      if (state.activeView === 'agents') renderAgentsStudio();
    } catch (err) {
      console.error('Failed to load agents:', err);
    }
  }

  function renderAgentsStudio() {
    const grid = $('agents-studio-grid');
    if (!grid) return;
    if (!state.agents.length) {
      grid.innerHTML = '<div class="col-span-3 text-sm text-slate-400 p-4">Loading agent definitions…</div>';
      return;
    }

    const accentMap = {
      'Orchestrator-01': { icon: 'hub', color: 'text-indigo-300', border: 'border-indigo-400/30', bg: 'bg-indigo-500/15' },
      'Researcher-A': { icon: 'travel_explore', color: 'text-sky-300', border: 'border-sky-400/30', bg: 'bg-sky-500/15' },
      'Validator-X': { icon: 'verified_user', color: 'text-emerald-300', border: 'border-emerald-400/30', bg: 'bg-emerald-500/15' },
    };

    grid.innerHTML = state.agents
      .map((a) => {
        const acc = accentMap[a.id] || accentMap['Orchestrator-01'];
        const toolBadges = (a.tools || [])
          .map((t) => `<span class="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/5 border border-white/10 text-slate-300">${escapeHtml(t)}</span>`)
          .join('');
        return `
          <div class="liquid-card p-5 flex flex-col gap-3.5">
            <div class="flex items-center gap-3">
              <div class="w-11 h-11 rounded-2xl ${acc.bg} ${acc.border} border flex items-center justify-center">
                <span class="material-symbols-outlined ${acc.color}" style="font-size:22px">${acc.icon}</span>
              </div>
              <div>
                <h3 class="text-base font-bold text-white">${escapeHtml(a.id)}</h3>
                <p class="text-[11px] font-mono text-slate-400 uppercase">${escapeHtml(a.role)}</p>
              </div>
            </div>
            <div class="flex flex-wrap gap-1.5">${toolBadges}</div>
            <div class="space-y-1.5 flex-1 flex flex-col">
              <label class="text-[10px] font-mono uppercase tracking-widest text-slate-400">System Instruction</label>
              <textarea data-prompt-agent="${escapeHtml(a.id)}" rows="4"
                        class="glass-input w-full p-3 text-xs leading-relaxed resize-none flex-1">${escapeHtml(a.prompt)}</textarea>
            </div>
          </div>
        `;
      })
      .join('');
  }

  $('btn-save-prompts')?.addEventListener('click', async () => {
    const prompts = {};
    document.querySelectorAll('[data-prompt-agent]').forEach((el) => {
      prompts[el.dataset.promptAgent] = el.value;
    });
    const res = await fetch('/api/agents/prompts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompts }),
    });
    localStorage.setItem(STORAGE_PROMPTS_KEY, JSON.stringify(prompts));
    if (res.ok) {
      await fetchAgents();
      showToast('Agent system prompts updated for next mission.', 'success');
    }
  });

  $('btn-reset-prompts')?.addEventListener('click', async () => {
    localStorage.removeItem(STORAGE_PROMPTS_KEY);
    const res = await fetch('/api/agents/prompts/reset', { method: 'POST' });
    if (res.ok) {
      await fetchAgents();
      showToast('Agent prompts restored to factory defaults.', 'info');
    }
  });

  $('btn-run-sandbox')?.addEventListener('click', async () => {
    const tool = $('sandbox-tool-select').value;
    const input = $('sandbox-tool-input').value.trim();
    const out = $('sandbox-output');
    if (!input) {
      showToast('Enter a query or URL to test the tool.', 'warn');
      return;
    }
    out.classList.remove('hidden');
    out.textContent = `Executing ${tool}…`;
    try {
      const keys = getSessionKeys();
      const res = await fetch('/api/tools/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool, input, tavily_api_key: keys.tavily || null }),
      });
      const data = await res.json();
      out.textContent = JSON.stringify(data, null, 2);
    } catch (err) {
      out.textContent = `Tool error: ${err.message}`;
    }
  });

  // ─── Workflow Blueprints ──────────────────────────────────────────────────
  function renderBlueprints() {
    const grid = $('workflow-blueprints-grid');
    if (!grid) return;
    grid.innerHTML = BLUEPRINTS.map(
      (bp) => `
      <div class="liquid-card p-6 flex flex-col justify-between gap-4">
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="badge-active px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase">${bp.badge}</span>
            <span class="text-[11px] font-mono text-slate-400">temp=${bp.temperature}</span>
          </div>
          <h3 class="text-lg font-bold text-white">${bp.title}</h3>
          <p class="text-xs text-slate-400 leading-relaxed">${bp.description}</p>
          <div class="p-3 rounded-xl bg-slate-950/60 border border-white/10 text-xs font-mono text-slate-300">
            "${bp.sampleQuery}"
          </div>
        </div>
        <button data-blueprint-id="${bp.id}" class="btn-primary py-2.5 px-4 text-xs flex items-center justify-center gap-1.5">
          <span class="material-symbols-outlined" style="font-size:16px">rocket_launch</span>
          Run Blueprint
        </button>
      </div>
    `
    ).join('');

    grid.querySelectorAll('[data-blueprint-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bp = BLUEPRINTS.find((b) => b.id === btn.dataset.blueprintId);
        if (!bp) return;
        switchView('dashboard');
        executeResearch({
          query: bp.sampleQuery,
          engine: $('topbar-engine-select').value,
          depth: bp.depth,
          enable_scraping: bp.enable_scraping,
          strict_citations: bp.strict_citations,
          temperature: bp.temperature,
        });
      });
    });
  }

  // ─── Terminal Logging ─────────────────────────────────────────────────────
  function renderFilteredLogs() {
    const box = $('system-logs');
    if (!box) return;
    const filtered =
      state.logFilter === 'all'
        ? state.allLogs
        : state.allLogs.filter((l) => l.agent === state.logFilter);

    const colorMap = {
      info: 'text-indigo-200/85',
      success: 'text-emerald-300',
      warn: 'text-amber-300',
      error: 'text-rose-300',
    };

    box.innerHTML = filtered
      .map(
        (l) => `
        <div class="flex items-start gap-2 ${colorMap[l.level] || 'text-slate-300'}">
          <span class="text-slate-500 shrink-0">[${escapeHtml(l.timestamp)}]</span>
          <span class="text-sky-400/90 shrink-0">[${escapeHtml(l.agent)}]</span>
          <span class="break-words">${escapeHtml(l.message)}</span>
        </div>`
      )
      .join('');
    box.scrollTop = box.scrollHeight;
    $('log-count').textContent = `${state.allLogs.length} events`;
  }

  function appendLog(agent, message, level = 'info', timestamp = null) {
    const ts = timestamp || new Date().toTimeString().split(' ')[0];
    state.allLogs.push({ agent, message, level, timestamp: ts });
    renderFilteredLogs();
  }

  document.querySelectorAll('.log-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.logFilter = btn.dataset.filter;
      document.querySelectorAll('.log-filter-btn').forEach((b) => {
        const active = b.dataset.filter === state.logFilter;
        b.className = active
          ? 'log-filter-btn px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-indigo-500/20 text-indigo-200 border border-indigo-400/30'
          : 'log-filter-btn px-2.5 py-0.5 rounded-full text-[10px] font-mono text-slate-400 hover:text-white bg-white/5';
      });
      renderFilteredLogs();
    });
  });

  $('btn-clear-logs')?.addEventListener('click', () => {
    state.allLogs = [];
    renderFilteredLogs();
  });

  $('btn-copy-logs')?.addEventListener('click', async () => {
    const text = state.allLogs.map((l) => `[${l.timestamp}] [${l.agent}] ${l.message}`).join('\n');
    await navigator.clipboard.writeText(text || 'No logs');
    showToast('System logs copied to clipboard.', 'success');
  });

  // ─── Agent Card & Graph Status Updaters ───────────────────────────────────
  function setAgentCardState(agentId, status, metricValue = null, progress = null) {
    const card = $(`card-${agentId}`);
    const badge = $(`badge-${agentId}`);
    if (!card || !badge) return;

    card.classList.remove('agent-card-processing', 'agent-card-active', 'agent-card-complete');
    if (status === 'processing') {
      card.classList.add('agent-card-processing');
      badge.className = 'badge-process px-3 py-1 rounded-full text-[10px] font-mono font-semibold uppercase tracking-widest animate-pulse';
      badge.textContent = 'Processing';
    } else if (status === 'active') {
      card.classList.add('agent-card-active');
      badge.className = 'badge-active px-3 py-1 rounded-full text-[10px] font-mono font-semibold uppercase tracking-widest';
      badge.textContent = 'Active';
    } else if (status === 'complete') {
      card.classList.add('agent-card-complete');
      badge.className = 'badge-complete px-3 py-1 rounded-full text-[10px] font-mono font-semibold uppercase tracking-widest';
      badge.textContent = 'Complete';
    } else {
      badge.className = 'badge-standby px-3 py-1 rounded-full text-[10px] font-mono font-semibold uppercase tracking-widest';
      badge.textContent = 'Standby';
    }

    if (metricValue !== null && $(`metric-${agentId}`)) {
      $(`metric-${agentId}`).textContent = metricValue;
    }
    if (progress !== null && $(`bar-${agentId}`)) {
      $(`bar-${agentId}`).style.width = `${progress}%`;
    }
  }

  function setPipelineStep(stepId, stateName) {
    const el = $(stepId);
    if (!el) return;
    const dot = el.querySelector('span:first-child');
    el.classList.remove('border-indigo-400/50', 'border-sky-400/50', 'border-emerald-400/50', 'bg-indigo-500/10', 'bg-sky-500/10', 'bg-emerald-500/10');
    if (stateName === 'running') {
      el.classList.add('border-sky-400/50', 'bg-sky-500/10');
      dot.className = 'w-2 h-2 rounded-full bg-sky-400 animate-ping';
    } else if (stateName === 'done') {
      el.classList.add('border-emerald-400/50', 'bg-emerald-500/10');
      dot.className = 'w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]';
    } else {
      dot.className = 'w-2 h-2 rounded-full bg-slate-500';
    }
  }

  function resetAllPipelineVisuals() {
    setAgentCardState('Orchestrator-01', 'active');
    setAgentCardState('Researcher-A', 'standby');
    setAgentCardState('Validator-X', 'standby');
    ['step-orchestrator', 'step-researcher', 'step-validator', 'step-synthesis'].forEach((id) =>
      setPipelineStep(id, 'idle')
    );
    $('graph-stage-pill').textContent = 'IDLE';
    $('graph-stage-pill').className = 'badge-standby px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase';
  }

  // Click agent cards on dashboard to open Agents Studio
  ['Orchestrator-01', 'Researcher-A', 'Validator-X'].forEach((id) => {
    $(`card-${id}`)?.addEventListener('click', () => switchView('agents'));
  });

  // Graph interactions
  document.querySelectorAll('.graph-node').forEach((node) => {
    node.addEventListener('click', () => {
      const meta = NODE_META[node.dataset.node];
      if (!meta) return;
      $('inspector-node-title').textContent = meta.title;
      $('inspector-node-desc').textContent = meta.desc;
      $('inspector-node-badge').textContent = meta.badge;
    });
  });

  $('btn-graph-pulse')?.addEventListener('click', () => window.MidnightVisuals?.pulseFullPipeline());
  $('btn-graph-expand')?.addEventListener('click', () => switchView('workflows'));

  // ─── Mission Workspace Sub-tabs ───────────────────────────────────────────
  function switchMissionSubtab(name) {
    document.querySelectorAll('.mission-subtab').forEach((btn) => {
      const active = btn.dataset.subtab === name;
      btn.className = active
        ? 'mission-subtab px-3.5 py-1.5 rounded-full text-xs font-medium bg-indigo-500/20 text-indigo-200 border border-indigo-400/30'
        : 'mission-subtab px-3.5 py-1.5 rounded-full text-xs font-medium text-slate-400 hover:text-white border border-transparent';
    });
    ['report', 'sources', 'trace'].forEach((tab) => {
      $(`subtab-${tab}`)?.classList.toggle('hidden', tab !== name);
    });
  }

  document.querySelectorAll('.mission-subtab').forEach((btn) => {
    btn.addEventListener('click', () => switchMissionSubtab(btn.dataset.subtab));
  });

  function renderMissionSources() {
    const container = $('subtab-sources');
    const sources = state.currentMission.sources;
    $('mission-sources-count').textContent = String(sources.length);

    if (!sources.length) {
      container.innerHTML = '<div class="col-span-2 text-xs text-slate-400 py-6 text-center">No web sources indexed yet.</div>';
      return;
    }

    container.innerHTML = sources
      .map(
        (s, idx) => `
        <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer"
           class="p-3.5 rounded-2xl bg-slate-900/70 border border-white/10 hover:border-sky-400/40 transition-all flex flex-col gap-2 group">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300">[${idx + 1}] ${escapeHtml(s.domain)}</span>
            <span class="text-[10px] font-mono ${s.status === 'scraped' ? 'text-emerald-300' : 'text-sky-300'} uppercase">
              ${s.status === 'scraped' ? 'BS4 Scraped' : 'Tavily Hit'} · ${Math.round((s.score || 0.85) * 100)}%
            </span>
          </div>
          <div class="text-xs font-semibold text-white group-hover:text-sky-300 transition-colors line-clamp-2">${escapeHtml(s.title)}</div>
          <div class="text-[11px] text-slate-400 line-clamp-2">${escapeHtml(s.content)}</div>
        </a>`
      )
      .join('');
  }

  function renderMissionTrace() {
    const container = $('subtab-trace');
    container.innerHTML = state.currentMission.logs
      .map(
        (l) => `
        <div class="flex items-start gap-2.5 py-1 border-b border-white/5">
          <span class="text-slate-500 shrink-0">${escapeHtml(l.timestamp)}</span>
          <span class="text-sky-300 shrink-0 w-28 truncate">${escapeHtml(l.agent)}</span>
          <span class="text-slate-200">${escapeHtml(l.message)}</span>
        </div>`
      )
      .join('');
  }

  // ─── Execute Research Pipeline (SSE) ──────────────────────────────────────
  async function executeResearch(options) {
    const opts = typeof options === 'string' ? { query: options } : options;
    const query = (opts.query || '').trim();
    if (!query) {
      showToast('Enter a research topic first.', 'warn');
      return;
    }
    if (state.isRunning) {
      showToast('A mission is already executing. Please wait for synthesis to finish.', 'warn');
      return;
    }

    state.isRunning = true;
    switchView('dashboard');
    resetAllPipelineVisuals();
    switchMissionSubtab('report');

    const engine = opts.engine || $('topbar-engine-select').value || 'auto';
    const depth = opts.depth || 'standard';
    const enable_scraping = opts.enable_scraping !== undefined ? opts.enable_scraping : true;
    const strict_citations = opts.strict_citations !== undefined ? opts.strict_citations : true;
    const temperature = opts.temperature !== undefined ? opts.temperature : 0.2;

    state.currentMission = {
      query,
      report: '',
      sources: [],
      logs: [],
      mode: 'live',
      model: engine,
      startTime: performance.now(),
      timerInterval: null,
    };

    $('hero-idle').classList.add('hidden');
    $('hero-mission').classList.remove('hidden');
    $('hero-mission').classList.add('flex');
    $('mission-query-title').textContent = query;
    $('mission-mode-pill').textContent = 'RUNNING';
    $('mission-mode-pill').className = 'badge-process px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-wider animate-pulse';
    $('mission-model-label').textContent = `${engine.toUpperCase()} · ${depth.toUpperCase()}`;
    $('mission-sources-count').textContent = '0';
    $('subtab-sources').innerHTML = '';
    $('subtab-trace').innerHTML = '';

    $('subtab-report').innerHTML = `
      <div class="flex flex-col items-center justify-center py-14 gap-3 text-center">
        <div class="w-11 h-11 rounded-full border-2 border-indigo-500/25 border-t-sky-400 spinner-ring"></div>
        <div class="text-sm font-semibold text-indigo-200">Orchestrating Multi-Agent Pipeline…</div>
        <div class="text-xs font-mono text-slate-400">Orchestrator-01 → Researcher-A → Validator-X</div>
      </div>
    `;

    state.currentMission.timerInterval = setInterval(() => {
      const elapsed = ((performance.now() - state.currentMission.startTime) / 1000).toFixed(1);
      $('mission-timer').textContent = `${elapsed}s`;
    }, 100);

    appendLog('System', `Dispatching mission: "${query}"`, 'info');
    window.MidnightVisuals?.setSphereState('orchestrating');
    window.MidnightVisuals?.pulseEdge('edge-input-orch', '#818cf8');

    try {
      const sessionKeys = getSessionKeys();
      const savedPrompts = getSavedPrompts();
      const response = await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          engine,
          depth,
          enable_scraping,
          strict_citations,
          temperature,
          api_keys: Object.keys(sessionKeys).length ? sessionKeys : null,
          prompts: Object.keys(savedPrompts).length ? savedPrompts : null,
        }),
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamingBuffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6).trim();
          if (!raw) continue;

          let evt;
          try {
            evt = JSON.parse(raw);
          } catch {
            continue;
          }

          const { type, agent, level, message, data, timestamp } = evt;

          if (type === 'stage') {
            appendLog(agent, message, level, timestamp);
            state.currentMission.logs.push({ agent, message, timestamp });
            renderMissionTrace();

            const st = data?.stage;
            if (st === 'orchestrating') {
              $('graph-stage-pill').textContent = 'ORCHESTRATING';
              $('graph-stage-pill').className = 'badge-active px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase';
              setPipelineStep('step-orchestrator', 'running');
              window.MidnightVisuals?.setSphereState('orchestrating');
              if (data?.provider === 'demo') {
                $('mission-model-label').textContent = `SIMULATION · ${depth.toUpperCase()}`;
              } else if (data?.model) {
                $('mission-model-label').textContent = `${data.model} · ${depth.toUpperCase()}`;
              }
            } else if (st === 'researching') {
              $('graph-stage-pill').textContent = 'RESEARCHING';
              $('graph-stage-pill').className = 'badge-process px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase';
              setPipelineStep('step-orchestrator', 'done');
              setPipelineStep('step-researcher', 'running');
              window.MidnightVisuals?.setSphereState('researching');
              window.MidnightVisuals?.pulseEdge('edge-orch-res', '#38bdf8');
            } else if (st === 'validating') {
              $('graph-stage-pill').textContent = 'VALIDATING';
              $('graph-stage-pill').className = 'badge-complete px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase';
              setPipelineStep('step-researcher', 'done');
              setPipelineStep('step-validator', 'running');
              window.MidnightVisuals?.setSphereState('validating');
              window.MidnightVisuals?.pulseEdge('edge-tavily-val', '#34d399');
            }
          } else if (type === 'agent_status') {
            appendLog(agent, message, level, timestamp);
            state.currentMission.logs.push({ agent, message, timestamp });
            renderMissionTrace();
            if (agent === 'Orchestrator-01') {
              setAgentCardState('Orchestrator-01', data?.status || 'active', `${data?.load || 94}%`, data?.load || 94);
            } else if (agent === 'Researcher-A') {
              setAgentCardState('Researcher-A', data?.status || 'processing', `${data?.throughput || 72}%`, data?.throughput || 72);
            } else if (agent === 'Validator-X') {
              setAgentCardState('Validator-X', data?.status || 'processing', `${data?.accuracy || 99.8}%`, 99);
            }
          } else if (type === 'tool_call') {
            appendLog(agent, message, level, timestamp);
            state.currentMission.logs.push({ agent, message, timestamp });
            renderMissionTrace();
            if (data?.tool === 'tavily') window.MidnightVisuals?.pulseEdge('edge-res-tavily', '#38bdf8');
            if (data?.tool === 'bs4') window.MidnightVisuals?.pulseEdge('edge-res-bs4', '#38bdf8');
          } else if (type === 'source') {
            const src = data?.source;
            if (src) {
              const idx = state.currentMission.sources.findIndex((s) => s.url === src.url);
              if (idx >= 0) state.currentMission.sources[idx] = src;
              else state.currentMission.sources.push(src);
              renderMissionSources();
            }
            appendLog(agent, message, level, timestamp);
          } else if (type === 'token') {
            streamingBuffer += data?.chunk || message || '';
            $('subtab-report').innerHTML = marked.parse(streamingBuffer);
            setPipelineStep('step-synthesis', 'running');
          } else if (type === 'log') {
            appendLog(agent, message, level, timestamp);
          } else if (type === 'final_result') {
            const finalMd = message || streamingBuffer;
            state.currentMission.report = finalMd;
            $('subtab-report').innerHTML = marked.parse(finalMd);

            if (data?.mission) {
              const existing = getLocalMissions().filter((m) => m.id !== data.mission.id);
              saveLocalMissions([data.mission, ...existing]);
            }

            setPipelineStep('step-validator', 'done');
            setPipelineStep('step-synthesis', 'done');
            window.MidnightVisuals?.setSphereState('complete');
            window.MidnightVisuals?.pulseEdge('edge-val-synth', '#6ee7b7');

            const isSim = data?.mode === 'simulation';
            $('mission-mode-pill').textContent = isSim ? 'SIMULATION' : 'VERIFIED LIVE';
            $('mission-mode-pill').className = isSim
              ? 'badge-warn px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-wider'
              : 'badge-complete px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-wider';

            $('graph-stage-pill').textContent = 'COMPLETE';
            $('graph-stage-pill').className = 'badge-complete px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase';
            appendLog('System', `Mission synthesized in ${((data?.duration_ms || 0) / 1000).toFixed(2)}s.`, 'success', timestamp);
            showToast('Research briefing synthesized!', 'success');
          } else if (type === 'error') {
            appendLog(agent, message, 'error', timestamp);
            $('mission-mode-pill').textContent = 'ERROR';
            $('mission-mode-pill').className = 'badge-warn px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase';
            $('subtab-report').innerHTML = `
              <div class="p-4 rounded-2xl bg-rose-950/40 border border-rose-400/30 text-rose-200 text-sm space-y-3">
                <div class="font-semibold flex items-center gap-2">
                  <span class="material-symbols-outlined" style="font-size:18px">error</span>
                  Pipeline Execution Blocked
                </div>
                <p class="text-xs font-mono text-rose-200/90">${escapeHtml(message)}</p>
                <div class="flex flex-wrap gap-2 pt-1">
                  <button id="btn-inline-open-settings" class="btn-ghost px-3.5 py-1.5 text-xs">Configure API Keys</button>
                  <button id="btn-inline-run-sim" class="btn-primary px-4 py-1.5 text-xs">Run in Simulation Mode</button>
                </div>
              </div>
            `;
            $('btn-inline-open-settings')?.addEventListener('click', () => openSettingsModal());
            $('btn-inline-run-sim')?.addEventListener('click', () =>
              executeResearch({ query, engine: 'demo', depth, enable_scraping, strict_citations, temperature })
            );
          }
        }
      }
    } catch (err) {
      appendLog('System', `Connection error: ${err.message}`, 'error');
      showToast(`Pipeline error: ${err.message}`, 'error');
    } finally {
      clearInterval(state.currentMission.timerInterval);
      state.isRunning = false;
      fetchHealth();
      fetchMissions();
    }
  }

  // Report controls
  $('btn-reset-hero')?.addEventListener('click', () => {
    $('hero-mission').classList.add('hidden');
    $('hero-mission').classList.remove('flex');
    $('hero-idle').classList.remove('hidden');
    window.MidnightVisuals?.setSphereState('idle');
    resetAllPipelineVisuals();
  });

  $('btn-copy-report')?.addEventListener('click', async () => {
    if (!state.currentMission.report) return;
    await navigator.clipboard.writeText(state.currentMission.report);
    showToast('Markdown briefing copied to clipboard.', 'success');
  });

  function downloadMarkdown(filename, content) {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  $('btn-download-report')?.addEventListener('click', () => {
    if (!state.currentMission.report) return;
    const slug = state.currentMission.query.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'briefing';
    downloadMarkdown(`midnight-os-${slug}.md`, state.currentMission.report);
  });

  // ─── Intelligence Archive ─────────────────────────────────────────────────
  async function fetchMissions() {
    try {
      const res = await fetch('/api/missions');
      const data = await res.json();
      const remote = data.missions || [];
      const local = getLocalMissions();
      const mergedMap = new Map();
      for (const m of [...remote, ...local]) {
        if (m && m.id && !mergedMap.has(m.id)) mergedMap.set(m.id, m);
      }
      state.missions = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
      );
      saveLocalMissions(state.missions);
      renderArchiveList();
    } catch (err) {
      state.missions = getLocalMissions();
      renderArchiveList();
      console.error('Failed to fetch missions:', err);
    }
  }

  function renderArchiveList() {
    const list = $('archive-list');
    if (!list) return;
    const filter = ($('archive-search')?.value || '').toLowerCase();
    const items = state.missions.filter((m) => m.query.toLowerCase().includes(filter));

    if (!items.length) {
      list.innerHTML = '<div class="text-xs text-slate-500 text-center py-8">No missions recorded yet.</div>';
      return;
    }

    list.innerHTML = items
      .map((m) => {
        const active = m.id === state.selectedMissionId;
        const dt = new Date(m.created_at).toLocaleString();
        return `
          <button data-mission-id="${escapeHtml(m.id)}"
                  class="w-full text-left p-3.5 rounded-2xl border transition-all ${
                    active
                      ? 'bg-indigo-500/15 border-indigo-400/45'
                      : 'bg-slate-950/50 border-white/10 hover:border-white/25'
                  }">
            <div class="flex items-center justify-between gap-2 text-[10px] font-mono mb-1">
              <span class="${m.mode === 'simulation' ? 'text-amber-300' : 'text-emerald-300'} uppercase">${escapeHtml(m.mode || 'live')}</span>
              <span class="text-slate-500">${((m.duration_ms || 0) / 1000).toFixed(1)}s</span>
            </div>
            <div class="text-xs font-semibold text-white line-clamp-2">${escapeHtml(m.query)}</div>
            <div class="text-[10px] font-mono text-slate-500 mt-1.5">${escapeHtml(dt)} · ${(m.sources || []).length} sources</div>
          </button>
        `;
      })
      .join('');

    list.querySelectorAll('[data-mission-id]').forEach((btn) => {
      btn.addEventListener('click', () => selectArchiveMission(btn.dataset.missionId));
    });
  }

  function selectArchiveMission(id) {
    state.selectedMissionId = id;
    const m = state.missions.find((x) => x.id === id);
    renderArchiveList();
    if (!m) {
      $('archive-detail-empty').classList.remove('hidden');
      $('archive-detail-body').classList.add('hidden');
      return;
    }
    $('archive-detail-empty').classList.add('hidden');
    $('archive-detail-body').classList.remove('hidden');
    $('archive-detail-body').classList.add('flex');
    $('archive-detail-title').textContent = m.query;
    $('archive-detail-meta').textContent = `${(m.model || m.provider || 'auto').toUpperCase()} · ${(m.depth || 'standard').toUpperCase()} · ${((m.duration_ms || 0) / 1000).toFixed(2)}s · ${(m.sources || []).length} sources`;
    $('archive-detail-report').innerHTML = marked.parse(m.report || '');
  }

  $('archive-search')?.addEventListener('input', renderArchiveList);

  $('btn-archive-rerun')?.addEventListener('click', () => {
    const m = state.missions.find((x) => x.id === state.selectedMissionId);
    if (!m) return;
    executeResearch({ query: m.query, engine: m.provider === 'demo' ? 'demo' : 'auto', depth: m.depth || 'standard' });
  });

  $('btn-archive-export')?.addEventListener('click', () => {
    const m = state.missions.find((x) => x.id === state.selectedMissionId);
    if (!m) return;
    downloadMarkdown(`mission-${m.id}.md`, m.report || '');
  });

  $('btn-archive-delete')?.addEventListener('click', async () => {
    if (!state.selectedMissionId) return;
    await fetch(`/api/missions/${state.selectedMissionId}`, { method: 'DELETE' });
    saveLocalMissions(getLocalMissions().filter((m) => m.id !== state.selectedMissionId));
    state.selectedMissionId = null;
    $('archive-detail-empty').classList.remove('hidden');
    $('archive-detail-body').classList.add('hidden');
    await fetchMissions();
    await fetchHealth();
    showToast('Mission deleted from archive.', 'info');
  });

  $('btn-clear-missions')?.addEventListener('click', async () => {
    await fetch('/api/missions', { method: 'DELETE' });
    saveLocalMissions([]);
    state.selectedMissionId = null;
    $('archive-detail-empty').classList.remove('hidden');
    $('archive-detail-body').classList.add('hidden');
    await fetchMissions();
    await fetchHealth();
    showToast('Mission archive cleared.', 'info');
  });

  // ─── Modals & Triggers ────────────────────────────────────────────────────
  const deployModal = $('deploy-agent-modal');
  const settingsModal = $('settings-modal');

  function openDeployModal() {
    deployModal?.classList.remove('hidden');
    $('modal-query')?.focus();
  }
  function closeDeployModal() {
    deployModal?.classList.add('hidden');
  }

  function openSettingsModal() {
    settingsModal?.classList.remove('hidden');
  }
  function closeSettingsModal() {
    settingsModal?.classList.add('hidden');
  }

  $('btn-deploy-agent')?.addEventListener('click', openDeployModal);
  $('modal-close')?.addEventListener('click', closeDeployModal);
  deployModal?.addEventListener('click', (e) => {
    if (e.target === deployModal) closeDeployModal();
  });

  $('btn-open-settings')?.addEventListener('click', openSettingsModal);
  $('btn-sidebar-settings')?.addEventListener('click', openSettingsModal);
  $('settings-close')?.addEventListener('click', closeSettingsModal);
  settingsModal?.addEventListener('click', (e) => {
    if (e.target === settingsModal) closeSettingsModal();
  });

  $('modal-temp')?.addEventListener('input', (e) => {
    $('modal-temp-label').textContent = Number(e.target.value).toFixed(2);
  });

  $('modal-submit')?.addEventListener('click', () => {
    const query = $('modal-query').value.trim();
    if (!query) {
      showToast('Enter a research topic to launch.', 'warn');
      return;
    }
    closeDeployModal();
    executeResearch({
      query,
      engine: $('modal-engine').value,
      depth: $('modal-depth').value,
      enable_scraping: $('modal-scraping').checked,
      strict_citations: $('modal-citations').checked,
      temperature: parseFloat($('modal-temp').value),
    });
  });

  $('btn-save-settings')?.addEventListener('click', async () => {
    const payload = { persist_env: $('input-persist-env').checked };
    const g = $('input-google-key').value.trim();
    const o = $('input-openai-key').value.trim();
    const t = $('input-tavily-key').value.trim();
    const sessionKeys = getSessionKeys();
    if (g) {
      payload.google_api_key = g;
      sessionKeys.google = g;
    }
    if (o) {
      payload.openai_api_key = o;
      sessionKeys.openai = o;
    }
    if (t) {
      payload.tavily_api_key = t;
      sessionKeys.tavily = t;
    }
    sessionStorage.setItem(SESSION_KEYS_STORAGE, JSON.stringify(sessionKeys));

    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      $('input-google-key').value = '';
      $('input-openai-key').value = '';
      $('input-tavily-key').value = '';
      await fetchHealth();
      closeSettingsModal();
      showToast('System API settings saved.', 'success');
    }
  });

  $('btn-use-sim-mode')?.addEventListener('click', () => {
    $('topbar-engine-select').value = 'demo';
    $('modal-engine').value = 'demo';
    closeSettingsModal();
    showToast('Switched to Simulation Mode — ready to test immediately.', 'info');
  });

  // Top bar search triggers & Quick chips
  $('query-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') executeResearch($('query-input').value);
  });
  $('btn-search-trigger')?.addEventListener('click', () => executeResearch($('query-input').value));
  $('btn-topbar-run')?.addEventListener('click', () => executeResearch($('query-input').value));

  document.querySelectorAll('.quick-prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const q = chip.dataset.query;
      $('query-input').value = q;
      executeResearch({ query: q, engine: $('topbar-engine-select').value });
    });
  });

  // Global keyboard shortcuts (Cmd/Ctrl+K and Escape)
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      $('query-input')?.focus();
    }
    if (e.key === 'Escape') {
      closeDeployModal();
      closeSettingsModal();
    }
  });

  // ─── Boot Sequence ────────────────────────────────────────────────────────
  appendLog('System', 'Midnight OS v2026.2 Liquid Glass shell initialized.', 'info');
  appendLog('Orchestrator-01', 'LCEL Runnable pipeline online and awaiting objective.', 'success');
  fetchHealth();
  fetchAgents();
  fetchMissions();
})();
