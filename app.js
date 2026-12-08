
(() => {
  "use strict";

  const D = window.ROQ_DATA;
  const PROGRAMS = [1,2,3,4,5];

  const CLOUDFLARE_API_URL = "https://menelwars-tools-api.juniorbest1991.workers.dev/api/v1";
  const STORAGE_KEY = "roq_tools_premium_v1";
  const REMOTE_KEY = "roq_tools_remote_approved_v1";
  const NICK_KEY = "roq_tools_submitter_nick_v1";
  const RESERVATION_OWNER_KEY = "roq_recipe_reservation_owners_v1";
  const PLAYER_ACCOUNT_SESSION_KEY = "menelwars_player_account_session_v1";
  const CLOUDFLARE_SESSION_KEY = "menelwars_cloudflare_session_v1";
  const ADMIN_TOKEN_KEY = "menelwars_tools_admin_token_v1";
  const COMPANY_INCOME_KEY = "menelwars_tools_company_income_v1";
  const UI_STYLE_KEY = "menelwars_tools_ui_style_v1";
  const EXPERIMENTAL_UI_TEST_KEY = "menelwars_tools_experimental_ui_test_v1";
  let experimentalUiWarmInFlight=null;
  let experimentalUiWarmAt=0;

  function experimentalUiAllowed(account=cachedAccountStatus) {
    return Boolean(
      account &&
      account.admin &&
      Number(account.adminTier) >= 2 &&
      cachedAccountStatusToken === cloudflareSessionToken()
    );
  }

  function experimentalUiEnabled() {
    return localStorage.getItem(UI_STYLE_KEY)!=="classic";
  }

  function experimentalUiTestState() {
    if (!experimentalUiAllowed()) return {};
    try {
      const parsed=JSON.parse(localStorage.getItem(EXPERIMENTAL_UI_TEST_KEY)||"{}");
      return parsed&&typeof parsed==="object"?parsed:{};
    } catch (_) { return {}; }
  }

  function experimentalUiTest(key) {
    return Boolean(experimentalUiTestState()[key]);
  }

  function experimentalUiSyncTestControls() {
    const state=experimentalUiTestState();
    document.querySelectorAll("[data-experimental-ui-test]").forEach(input=>{
      input.checked=Boolean(state[input.dataset.experimentalUiTest]);
      input.disabled=!experimentalUiAllowed();
    });
  }

  function experimentalUiApply(account=cachedAccountStatus) {
    const allowed=experimentalUiAllowed(account);
    const testPanel=document.querySelector(".experimental-ui-test-panel");
    if (testPanel) testPanel.hidden=!allowed;
    const accountStyle=String(account?.preferences?.appearance||"");
    if (accountStyle==="modern"||accountStyle==="classic") localStorage.setItem(UI_STYLE_KEY,accountStyle);
    const enabled=experimentalUiEnabled();
    document.body.classList.toggle("experimental-ui",enabled);
    const indicator=el("experimental-ui-indicator");
    if (indicator) indicator.hidden=true;
    const toggle=el("experimental-ui-enabled");
    if (toggle) {
      toggle.checked=true;
      toggle.disabled=!allowed;
    }
    experimentalUiSyncTestControls();
    experimentalUiRefreshAttention();
    if (enabled) experimentalUiWarmAttentionData();
  }

  function accountAppearanceHtml(account) {
    const selected=String(account?.preferences?.appearance||localStorage.getItem(UI_STYLE_KEY)||"modern")==="classic"?"classic":"modern";
    return `<div class="account-card appearance-settings">
      <b>🎨 Wygląd aplikacji</b>
      <div class="appearance-options" role="group" aria-label="Wybierz wygląd aplikacji">
        <button type="button" data-appearance="modern" class="${selected==="modern"?"active":""}"><b>Nowoczesny 3D</b><small>Gradienty, cienie i głębia</small></button>
        <button type="button" data-appearance="classic" class="${selected==="classic"?"active":""}"><b>Klasyczny</b><small>Płaski i spokojniejszy</small></button>
      </div>
      <div id="account-appearance-note" class="account-note">Ustawienie działa na wszystkich urządzeniach zalogowanych na to konto.</div>
    </div>`;
  }

  function configureAccountAppearance(account) {
    document.querySelectorAll("[data-appearance]").forEach(button=>button.addEventListener("click",async()=>{
      const appearance=button.dataset.appearance==="classic"?"classic":"modern";
      const previous=experimentalUiEnabled()?"modern":"classic";
      if (appearance===previous) return;
      localStorage.setItem(UI_STYLE_KEY,appearance);
      if (cachedAccountStatus) cachedAccountStatus.preferences={...(cachedAccountStatus.preferences||{}),appearance};
      experimentalUiApply(cachedAccountStatus);
      document.querySelectorAll("[data-appearance]").forEach(option=>option.classList.toggle("active",option.dataset.appearance===appearance));
      const note=el("account-appearance-note");
      if (note) note.textContent="⏳ Zapisuję ustawienie…";
      try {
        await cloudflareApi("/auth/preferences",{method:"POST",token:await cloudflareEnsureSession(),body:{appearance}});
        if (note) note.textContent="✅ Wygląd zapisany na koncie.";
      } catch(err) {
        localStorage.setItem(UI_STYLE_KEY,previous);
        if (cachedAccountStatus) cachedAccountStatus.preferences={...(cachedAccountStatus.preferences||{}),appearance:previous};
        experimentalUiApply(cachedAccountStatus);
        document.querySelectorAll("[data-appearance]").forEach(option=>option.classList.toggle("active",option.dataset.appearance===previous));
        if (note) note.textContent=`❌ ${err&&err.message?err.message:"Nie udało się zapisać wyglądu."}`;
      }
    }));
  }

  function experimentalUiWarmAttentionData() {
    if (experimentalUiWarmInFlight) return experimentalUiWarmInFlight;
    if (Date.now()-experimentalUiWarmAt<2*60*1000) return Promise.resolve();
    experimentalUiWarmInFlight=Promise.allSettled([
      fetchApprovedRecipes({force:false}),
      gardenFetchData({force:false}),
      loadPayments({background:true}),
      loadGangDemandGlobal({force:false})
    ]).finally(()=>{
      experimentalUiWarmAt=Date.now();
      experimentalUiWarmInFlight=null;
      experimentalUiRefreshAttention();
    });
    return experimentalUiWarmInFlight;
  }

  function experimentalUiMark(selector,level="",label="") {
    document.querySelectorAll(selector).forEach(button=>{
      if (level) {
        button.dataset.attention=level;
        button.dataset.attentionLabel=label;
        button.title=label;
      } else {
        if (button.title===button.dataset.attentionLabel) button.removeAttribute("title");
        delete button.dataset.attention;
        delete button.dataset.attentionLabel;
      }
    });
  }

  function experimentalUiBuildIncomplete() {
    try {
      const profile=buildProfileStats(buildState);
      const hasAnyData=Boolean(
        buildPointsUsed()>0 ||
        profile.bonusesConfirmed ||
        profile.provided?.combatAttack ||
        profile.provided?.combatDefense ||
        profile.provided?.combatHp
      );
      return hasAnyData && !(
        buildPointsUsed()>0 &&
        profile.bonusesConfirmed &&
        profile.provided?.combatAttack &&
        profile.provided?.combatDefense &&
        profile.provided?.combatHp
      );
    } catch (_) {
      return false;
    }
  }

  function experimentalUiRefreshAttention() {
    const reset=()=>{
      experimentalUiMark('[data-module="garden"], [data-module="distillery"], [data-module="gang"], [data-module="builds"]');
      experimentalUiMark('[data-subtab="payments-view"], [data-subtab="company-view"], [data-subtab="demand-view"], [data-subtab="optimizer-view"], [data-subtab="distillery-admin-view"]');
      experimentalUiMark('[data-gang-menu-target="payments-view"], [data-gang-menu-target="company-view"], [data-gang-menu-target="demand-view"]');
    };
    const testState=experimentalUiTestState();
    let gardenReady=Boolean(testState.gardenReady);
    try {
      gardenReady=gardenReady||[1,2,3,4,5,6,7,8].some(plot=>gardenReadyReminderDue(gardenOwnExperimentForPlot(plot)));
    } catch (_) {}
    let gardenQuestion=false;
    try {
      gardenQuestion=[1,2,3,4,5,6,7,8].some(plot=>{
        const item=gardenOwnExperimentForPlot(plot);
        return item&&gardenNeedsModelCheck(item,gardenPhaseSummary(item));
      });
    } catch (_) {}

    let distillerySoon=Boolean(testState.distillerySoon);
    try {
      distillerySoon=distillerySoon||Object.values(recipeReservations||{}).some(reservation=>{
        const left=Number(reservation?.expiresAt||0)-Date.now();
        return accountOwnsReservation(reservation) && left>0 && left<=60*60*1000;
      });
    } catch (_) {}

    let paymentProblem=Boolean(testState.paymentDebt||testState.aiBlocked);
    try {
      const nick=normalizedPlayerNick(cachedAccountNick());
      const own=(latestGangPayload?.players||[]).find(player=>normalizedPlayerNick(player?.nick)===nick);
      paymentProblem=paymentProblem||Boolean(own && (Number(own.saldo)<0 || Number(own.aiDumpBalance)<0));
    } catch (_) {}

    let demandOffer=Boolean(testState.demandOffer);
    try {
      demandOffer=demandOffer||(gangDemandCacheGlobal?.entries||[]).some(entry=>
        !entry.completed && entry.isOwner && (entry.offers||[]).some(offer=>!offer.withdrawn&&!offer.isMine)
      );
    } catch (_) {}

    experimentalUiMark(
      '[data-module="garden"]',
      gardenReady?"action":gardenQuestion?"info":"",
      gardenReady?"Możliwy zbiór":gardenQuestion?"Opcjonalne pytanie o etap":""
    );
    const pendingSubmissions=Math.max(0,Number(adminModuleAttentionGlobal?.pendingSubmissions)||0);
    const companyChanges=experimentalUiAllowed()
      ? Math.max(0,Number(adminModuleAttentionGlobal?.companyChanges)||0)
      : 0;
    experimentalUiMark('[data-module="distillery"]',pendingSubmissions?"critical":distillerySoon?"action":"",pendingSubmissions?`${pendingSubmissions} receptur do akceptacji`:distillerySoon?"Rezerwacja: < 1 godz.":"");
    const buildIncomplete=Boolean(testState.buildIncomplete||experimentalUiBuildIncomplete());
    experimentalUiMark('[data-module="builds"]',buildIncomplete?"suggestion":"",buildIncomplete?"Build do uzupełnienia":"");
    experimentalUiMark('.build-card-list > [data-build-scope="mine"]:first-child',testState.buildIncomplete?"suggestion":"",testState.buildIncomplete?"Test: build wymaga uzupełnienia":"");
    experimentalUiMark('[data-module="gang"]',paymentProblem?"critical":companyChanges||demandOffer?"action":"",paymentProblem?"Sprawdź wpłaty":companyChanges?"Sprawdź zmiany w Spółce":demandOffer?"Ktoś ma Twój przedmiot":"");
    experimentalUiMark('[data-subtab="payments-view"]',paymentProblem?"critical":"",paymentProblem?"Dług lub blokada kopania":"");
    experimentalUiMark('[data-subtab="demand-view"]',demandOffer?"action":"",demandOffer?"Ktoś ma Twój przedmiot":"");
    experimentalUiMark('[data-subtab="optimizer-view"]',distillerySoon?"action":"",distillerySoon?"Rezerwacja: < 1 godz.":"");
    experimentalUiMark('[data-subtab="distillery-admin-view"]',pendingSubmissions?"critical":"",pendingSubmissions?`${pendingSubmissions} receptur do akceptacji`:"");
    experimentalUiMark('[data-subtab="company-view"]',companyChanges?"action":"",companyChanges?"Plan Spółki wymaga uwagi":"");
    experimentalUiMark('[data-gang-menu-target="payments-view"]',paymentProblem?"critical":"",paymentProblem?"Dług lub blokada kopania":"");
    experimentalUiMark('[data-gang-menu-target="company-view"]',companyChanges?"action":"",companyChanges?"Plan Spółki wymaga uwagi":"");
    experimentalUiMark('[data-gang-menu-target="demand-view"]',demandOffer?"action":"",demandOffer?"Ktoś ma Twój przedmiot":"");
  }

  const COMPANY_BASE_SALARY = 160;
  const COMPANY_SALARY_RATIO = 0.50;

  const DISPLAY_NAMES = {
  "Ziemniak irga": 'Ziemniaki "Irga"',
  "Ziemniak vinieta": 'Ziemniaki "Vineta"',
  "Obierki jabłek": "Obierki po jabłkach",
  "Obierki ziemniaków": "Obierki po ziemniakach",
  "Cukier": 'Cukier "Klasyczny"',
  "Jabłko": "Zgniłe Jabłko",

  "Instant": 'Drożdże "Instant"',
  "Babuni": "Drożdże Babuni",
  "Klasyczne": "Drożdże klasyczne",
  "Piekarskie": "Drożdże piekarskie",
  "Turbo": "Turbo drożdże",
  "Winiarskie": "Drożdże winiarskie",

  "Górski strumyk": 'Woda "Górski strumyk"',
  "Menel zdrój": 'Woda "Menel Zdrój"'
};

function displayName(name) {
  return DISPLAY_NAMES[name] || name;
}

  const MAP = [
    ["Wilanów", "Agresywny", "⚔️"],
    ["Mokotów", "Przyjacielski", "🤝"],
    ["Ursynów", "Przyjacielski", "🤝"],
    ["Ochota", "Neutralny", "⚪"],
    ["Śródmieście", "Agresywny", "⚔️"],
    ["Bemowo", "Błagalny", "🙏"],
    ["Wola", "Błagalny", "🙏"],
    ["Żoliborz", "Przyjacielski", "🤝"],
    ["Bielany", "Przyjacielski", "🤝"],
    ["Praga", "Błagalny", "🙏"],
    ["Białołęka", "Neutralny", "⚪"],
    ["Targówek", "Błagalny", "🙏"]
  ];

const MAP_POSITIONS = {
  "Bielany":      { x: 28.7, y: 12.2 },
  "Białołęka":    { x: 62.0, y: 16.7 },
  "Żoliborz":     { x: 19.2, y: 29.8 },
  "Targówek":     { x: 81.7, y: 33.6 },
  "Bemowo":       { x: 13.5, y: 47.7 },
  "Śródmieście":  { x: 46.8, y: 48.9 },
  "Praga":        { x: 86.1, y: 55.2 },
  "Wola":         { x: 22.0, y: 61.4 },
  "Ochota":       { x: 20.2, y: 75.9 },
  "Mokotów":      { x: 50.8, y: 73.3 },
  "Wilanów":      { x: 77.9, y: 80.9 },
  "Ursynów":      { x: 39.6, y: 92.4 }
};

const MAP_ROUTE_DISTRICTS = [
  "Bielany","Białołęka","Targówek","Praga","Śródmieście","Wola",
  "Bemowo","Żoliborz","Ochota","Mokotów","Wilanów","Ursynów"
];

const MAP_ROUTE_MINUTES = [
  [0,5,7,8,8,6,6,4,10,13,18,17],
  [5,0,3,6,8,8,10,4,11,13,17,17],
  [7,3,0,5,7,8,11,5,11,12,15,16],
  [8,6,5,0,3,5,9,4,7,7,11,12],
  [8,8,7,3,0,3,7,5,4,6,10,10],
  [6,8,8,5,3,0,5,4,4,7,12,12],
  [6,10,11,9,7,5,0,6,6,10,15,14],
  [4,4,5,4,5,4,6,0,7,10,15,14],
  [10,11,11,7,4,4,6,7,0,5,10,9],
  [13,13,12,7,6,7,10,10,5,0,5,5],
  [18,17,15,11,10,12,15,15,10,5,0,3],
  [17,17,16,12,10,12,14,14,9,5,3,0]
];

const MAP_VIP_FREE_MINUTES = 5;
let mapRouteMode = "vip";

function mapRouteLexLess(a,b) {
  if (!b) return true;
  if (a.wait !== b.wait) return a.wait < b.wait;
  if (a.hops !== b.hops) return a.hops < b.hops;
  return a.nominal < b.nominal;
}

function mapRouteNormal(startIndex) {
  const n = MAP_ROUTE_DISTRICTS.length;
  const fullMask = (1 << n) - 1;
  const size = 1 << n;
  const costs = Array.from({length:size},()=>Array(n).fill(Infinity));
  const prev = Array.from({length:size},()=>Array(n).fill(null));
  const startMask = 1 << startIndex;
  costs[startMask][startIndex] = 0;

  for (let mask=0; mask<size; mask++) {
    if (!(mask & startMask)) continue;
    for (let last=0; last<n; last++) {
      const current = costs[mask][last];
      if (!Number.isFinite(current)) continue;
      for (let next=0; next<n; next++) {
        if (mask & (1 << next)) continue;
        const nextMask = mask | (1 << next);
        const candidate = current + MAP_ROUTE_MINUTES[last][next];
        if (candidate < costs[nextMask][next]) {
          costs[nextMask][next] = candidate;
          prev[nextMask][next] = [mask,last];
        }
      }
    }
  }

  let end = 0;
  let best = Infinity;
  for (let last=0; last<n; last++) {
    if (costs[fullMask][last] < best) {
      best = costs[fullMask][last];
      end = last;
    }
  }

  const route = [];
  let mask = fullMask;
  let last = end;
  while (true) {
    route.push(last);
    const p = prev[mask][last];
    if (!p) break;
    mask = p[0];
    last = p[1];
  }
  route.reverse();

  return {
    mode:"normal",
    route,
    wait:best,
    nominal:best,
    hops:Math.max(0,route.length-1)
  };
}

function mapRouteVip(startIndex) {
  const n = MAP_ROUTE_DISTRICTS.length;
  const fullMask = (1 << n) - 1;
  const startMask = 1 << startIndex;
  const dist = new Map();
  const prev = new Map();
  const heap = [];

  const keyOf = (mask,last) => `${mask}|${last}`;

  const heapPush = node => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = Math.floor((i-1)/2);
      if (!mapRouteLexLess(heap[i].cost,heap[parent].cost)) break;
      [heap[i],heap[parent]] = [heap[parent],heap[i]];
      i = parent;
    }
  };

  const heapPop = () => {
    if (!heap.length) return null;
    const top = heap[0];
    const tail = heap.pop();
    if (heap.length && tail) {
      heap[0] = tail;
      let i = 0;
      while (true) {
        const left = i*2+1;
        const right = left+1;
        let best = i;
        if (left < heap.length && mapRouteLexLess(heap[left].cost,heap[best].cost)) best = left;
        if (right < heap.length && mapRouteLexLess(heap[right].cost,heap[best].cost)) best = right;
        if (best === i) break;
        [heap[i],heap[best]] = [heap[best],heap[i]];
        i = best;
      }
    }
    return top;
  };

  const startKey = keyOf(startMask,startIndex);
  const startCost = {wait:0,hops:0,nominal:0};
  dist.set(startKey,startCost);
  heapPush({mask:startMask,last:startIndex,key:startKey,cost:startCost});

  let finishNode = null;

  while (heap.length) {
    const node = heapPop();
    if (!node) break;
    const known = dist.get(node.key);
    if (!known || known.wait !== node.cost.wait || known.hops !== node.cost.hops || known.nominal !== node.cost.nominal) {
      continue;
    }

    if (node.mask === fullMask) {
      finishNode = node;
      break;
    }

    for (let next=0; next<n; next++) {
      if (next === node.last) continue;
      const nominalEdge = MAP_ROUTE_MINUTES[node.last][next];
      const waitEdge = Math.max(0,nominalEdge - MAP_VIP_FREE_MINUTES);
      const nextMask = node.mask | (1 << next);
      const nextKey = keyOf(nextMask,next);
      const candidate = {
        wait:node.cost.wait + waitEdge,
        hops:node.cost.hops + 1,
        nominal:node.cost.nominal + nominalEdge
      };

      if (mapRouteLexLess(candidate,dist.get(nextKey))) {
        dist.set(nextKey,candidate);
        prev.set(nextKey,{key:node.key,from:node.last,to:next,mask:node.mask});
        heapPush({mask:nextMask,last:next,key:nextKey,cost:candidate});
      }
    }
  }

  if (!finishNode) return null;

  const route = [finishNode.last];
  let key = finishNode.key;
  while (prev.has(key)) {
    const step = prev.get(key);
    route.push(step.from);
    key = step.key;
  }
  route.reverse();

  return {
    mode:"vip",
    route,
    wait:finishNode.cost.wait,
    nominal:finishNode.cost.nominal,
    hops:finishNode.cost.hops
  };
}

function mapRouteSolve(startName,mode) {
  const startIndex = MAP_ROUTE_DISTRICTS.indexOf(startName);
  if (startIndex < 0) return null;
  return mode === "normal"
    ? mapRouteNormal(startIndex)
    : mapRouteVip(startIndex);
}

function mapRenderRouteResult() {
  const host = el("map-route-result");
  const startSelect = el("map-route-start");
  if (!host || !startSelect) return;

  const result = mapRouteSolve(startSelect.value,mapRouteMode);
  if (!result) {
    host.innerHTML = `<div class="empty">Nie udało się wyznaczyć trasy.</div>`;
    return;
  }

  const visited = new Set();
  const steps = result.route.map((index,routeIndex) => {
    const district = MAP_ROUTE_DISTRICTS[index];
    const previous = routeIndex > 0 ? result.route[routeIndex-1] : null;
    const nominal = previous == null ? 0 : MAP_ROUTE_MINUTES[previous][index];
    const wait = previous == null
      ? 0
      : result.mode === "vip"
        ? Math.max(0,nominal-MAP_VIP_FREE_MINUTES)
        : nominal;
    const revisit = visited.has(index);
    visited.add(index);

    return `
      <div class="map-route-step">
        <span class="hop">${routeIndex+1}</span>
        <span>
          <b>${escapeHtml(district)}</b>
          ${revisit ? `<span class="map-route-revisit"> · powrót przez odwiedzoną dzielnicę</span>` : ""}
        </span>
        <span>${routeIndex===0 ? "start" : `${nominal} min · czekasz ${wait}`}</span>
      </div>`;
  }).join("");

  host.innerHTML = `
    <div>
      <strong>${result.mode === "vip" ? "💎 VIP" : "🚶 Normal"} · optymalna trasa</strong>
      <div class="map-route-kpis">
        <div class="map-route-kpi"><span>Realne czekanie</span><strong>${result.wait} min</strong></div>
        <div class="map-route-kpi"><span>Przejazdy</span><strong>${result.hops}</strong></div>
        <div class="map-route-kpi"><span>Nominalnie</span><strong>${result.nominal} min</strong></div>
      </div>
      <div class="map-route-steps">${steps}</div>
    </div>`;
}

  const el = id => document.getElementById(id);

  function key(b,y,w,p) {
    return `${b}|${y}|${w}|${p}`;
  }

  function loadJson(k, fallback={}) {
    try {
      return JSON.parse(localStorage.getItem(k)) || fallback;
    } catch {
      return fallback;
    }
  }

  let premium = loadJson(STORAGE_KEY, {});
  let remoteApproved = loadJson(REMOTE_KEY, {});
  let recipeReservations = {};
  let recipeRanking = [];

  function backendConfigured() {
    return Boolean(CLOUDFLARE_API_URL);
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&","&amp;")
      .replaceAll("<","&lt;")
      .replaceAll(">","&gt;")
      .replaceAll('"',"&quot;")
      .replaceAll("'","&#039;");
  }

  function allRecipes() {

    const out = [];

    for (const baza of D.bases)
      for (const drozdze of D.yeasts)
        for (const woda of D.waters)
          for (const program of PROGRAMS) {

            const k = key(baza,drozdze,woda,program);

            let litry =
              Object.prototype.hasOwnProperty.call(D.known,k)
                ? Number(D.known[k])
                : null;

            // Zatwierdzone wyniki z serwera nadpisują bazę wbudowaną.
            if (Object.prototype.hasOwnProperty.call(remoteApproved,k)) {
              litry = Number(remoteApproved[k]);
            }

            out.push({
              baza,
              drozdze,
              woda,
              program,
              litry
            });
          }

    return out;
  }

  function available(r) {

    if (
      D.premiumBases.includes(r.baza) &&
      !premium[r.baza]
    ) {
      return false;
    }

    if (
      D.premiumYeasts.includes(r.drozdze) &&
      !premium[r.drozdze]
    ) {
      return false;
    }

    return true;
  }

  function fmt(n) {

    return Number(n)
      .toLocaleString(
        "pl-PL",
        {maximumFractionDigits:2}
      );
  }

  function trio(r) {
    return `${r.baza}|${r.drozdze}|${r.woda}`;
  }

  function compute() {

    const recipes =
      allRecipes();

    // Pełna baza — niezależna od zaznaczonych premium.
    const known =
      recipes
        .filter(
          recipe =>
            recipe.litry !== null
        )
        .sort(
          (a,b) =>
            b.litry - a.litry
        );

    const unknown =
      recipes
        .filter(
          recipe =>
            recipe.litry === null
        );

    // TYLKO podium / Top 3 respektuje zaznaczone składniki premium.
    const topKnown =
      recipes
        .filter(available)
        .filter(
          recipe =>
            recipe.litry !== null
        )
        .sort(
          (a,b) =>
            b.litry - a.litry
        );

    const trioMax =
      new Map();

    for (
      const r of known
    ) {
      trioMax.set(
        trio(r),
        Math.max(
          trioMax.get(
            trio(r)
          ) ?? -Infinity,
          r.litry
        )
      );
    }

    const vals =
      known
        .map(
          x => x.litry
        )
        .sort(
          (a,b) => a-b
        );

    const threshold =
      vals.length
        ? vals[
            Math.min(
              Math.floor(
                vals.length * .8
              ),
              vals.length - 1
            )
          ]
        : Infinity;

    for (
      const r of unknown
    ) {
      r.trioMax =
        trioMax.get(
          trio(r)
        ) ?? null;

      r.interesting =
        r.trioMax !== null &&
        r.trioMax >=
          threshold;
    }

    unknown.sort(
      (a,b) =>
        (b.trioMax ?? -1) -
        (a.trioMax ?? -1) ||
        a.baza.localeCompare(
          b.baza
        ) ||
        a.program -
        b.program
    );

    return {
      recipes,

      // Zachowujemy "avail" dla starszego renderProgress().
      // Od v20.6 oznacza całą bazę, nie filtr premium.
      avail:recipes,

      known,
      unknown,
      topKnown
    };
  }

  function renderPremium() {

    const names = [
      ...D.premiumBases,
      ...D.premiumYeasts
    ];

    el("premium-grid").innerHTML =
      names
        .map(name => `

          <label class="check-card">

            <input
              type="checkbox"
              data-premium="${name.replaceAll('"','&quot;')}"
              ${premium[name] ? "checked" : ""}
            >

            <span class="premium-name">${displayName(name)}</span>

          </label>

        `)
        .join("");

    document
      .querySelectorAll("[data-premium]")
      .forEach(cb => {

        cb.addEventListener(
          "change",
          () => {

            premium[cb.dataset.premium] =
              cb.checked;

            localStorage.setItem(
              STORAGE_KEY,
              JSON.stringify(premium)
            );

            renderAll();
          }
        );
      });
  }

  function recipeCard(r,i) {

    return `

      <article class="recipe-card">

        <div class="rank">
          ${i+1}.
        </div>

        <div class="recipe-main">

          <strong>
	  ${displayName(r.baza)}
	</strong>

	<small>
	  ${displayName(r.drozdze)} ·
	  ${displayName(r.woda)} ·
	  P${r.program}
	</small>

        </div>

        <div class="liters">
          ${fmt(r.litry)} l
        </div>

      </article>

    `;
  }

  function fillAvailableFilter(id, values, allLabel) {
    const select = el(id);
    if (!select || select.dataset.ready === "1") return;

    select.innerHTML =
      `<option value="">${allLabel}</option>` +
      values
        .map(value =>
          `<option value="${escapeHtml(String(value))}">${escapeHtml(displayName(String(value)))}</option>`
        )
        .join("");

    select.dataset.ready = "1";
    select.addEventListener("change", renderAll);
  }

  function setupAvailableRecipeFilters() {
    fillAvailableFilter("available-filter-base", D.bases, "Wszystkie bazy");
    fillAvailableFilter("available-filter-yeast", D.yeasts, "Wszystkie drożdże");
    fillAvailableFilter("available-filter-water", D.waters, "Wszystkie wody");
    fillAvailableFilter("available-filter-program", PROGRAMS.map(String), "Wszystkie programy");
  }

  function setupUnknownRecipeFilters() {
    fillAvailableFilter("unknown-filter-base", D.bases, "Wszystkie bazy");
    fillAvailableFilter("unknown-filter-yeast", D.yeasts, "Wszystkie drożdże");
    fillAvailableFilter("unknown-filter-water", D.waters, "Wszystkie wody");
    fillAvailableFilter("unknown-filter-program", PROGRAMS.map(String), "Wszystkie programy");
  }

  function renderAllAvailableRecipes(data) {
    setupAvailableRecipeFilters();

    const base = el("available-filter-base")?.value || "";
    const yeast = el("available-filter-yeast")?.value || "";
    const water = el("available-filter-water")?.value || "";
    const program = el("available-filter-program")?.value || "";

    const filtered = data.known.filter(recipe =>
      (!base || recipe.baza === base) &&
      (!yeast || recipe.drozdze === yeast) &&
      (!water || recipe.woda === water) &&
      (!program || String(recipe.program) === program)
    );

    const list = el("available-list");
    const summary = el("available-filter-summary");

    if (summary) {
      summary.textContent =
        `Pokazano ${filtered.length} z ${data.known.length} dostępnych recept.`;
    }

    if (list) {
      list.innerHTML =
        filtered.length
          ? filtered.map(recipeCard).join("")
          : `<div class="empty">Brak recept spełniających wybrane filtry.</div>`;
    }
  }

  function renderTop(data) {

    const top =
      data.topKnown.slice(
        0,
        3
      );

    const medal = ["🥇","🥈","🥉"];
    const place = ["1. miejsce","2. miejsce","3. miejsce"];
    const tone = ["gold","silver","bronze"];

    el("top-list").innerHTML =
      top.length
        ? `
            <div class="recipe-podium">
              ${top.map((recipe,index) => `
                <article class="podium-card ${tone[index] || ""}">
                  <div class="podium-head">
                    <span class="podium-medal">${medal[index] || "🏅"}</span>
                    <span class="podium-place">${place[index] || `${index+1}. miejsce`}</span>
                  </div>

                  <div class="podium-base">
                    ${escapeHtml(displayName(recipe.baza))}
                  </div>

                  <div class="podium-combo">
                    ${escapeHtml(displayName(recipe.drozdze))}
                    <span>·</span>
                    ${escapeHtml(displayName(recipe.woda))}
                    <span>·</span>
                    P${recipe.program}
                  </div>

                  <div class="podium-result">
                    ${fmt(recipe.litry)} l
                  </div>
                </article>
              `).join("")}
            </div>
          `
        : `
            <div class="empty">
              Brak znanych receptur dla zaznaczonych składników premium.
            </div>
          `;
  }

  function reservationOwnerMap() {
    try {
      const parsed =
        JSON.parse(
          localStorage.getItem(
            RESERVATION_OWNER_KEY
          ) || "{}"
        );

      return (
        parsed &&
        typeof parsed === "object"
          ? parsed
          : {}
      );
    } catch (err) {
      return {};
    }
  }

  function saveReservationOwnerMap(map) {
    localStorage.setItem(
      RESERVATION_OWNER_KEY,
      JSON.stringify(map || {})
    );
  }

  function reservationOwnerFor(recipe) {
    const recipeKey =
      key(
        recipe.baza,
        recipe.drozdze,
        recipe.woda,
        recipe.program
      );

    const map =
      reservationOwnerMap();

    const owner =
      map[recipeKey];

    if (!owner || !owner.token) {
      return null;
    }

    if (
      Number(owner.expiresAt) &&
      Number(owner.expiresAt) <
        Date.now()
    ) {
      delete map[recipeKey];
      saveReservationOwnerMap(map);
      return null;
    }

    return owner;
  }

  function saveReservationOwner(
    recipe,
    token,
    reservation
  ) {
    if (!token) return;

    const recipeKey =
      key(
        recipe.baza,
        recipe.drozdze,
        recipe.woda,
        recipe.program
      );

    const map =
      reservationOwnerMap();

    map[recipeKey] = {
      token,
      nick:
        String(
          reservation &&
          reservation.nick ||
          ""
        ),
      expiresAt:
        Number(
          reservation &&
          reservation.expiresAt
        ) || 0
    };

    saveReservationOwnerMap(map);
  }

  function clearReservationOwner(recipe) {
    const recipeKey =
      key(
        recipe.baza,
        recipe.drozdze,
        recipe.woda,
        recipe.program
      );

    const map =
      reservationOwnerMap();

    delete map[recipeKey];

    saveReservationOwnerMap(map);
  }

  function normalizedPlayerNick(value) {
    return String(value || "")
      .trim()
      .toLocaleLowerCase("pl-PL");
  }

  function cachedAccountNick() {
    if (
      !cachedAccountStatus ||
      !cachedAccountStatus.nick ||
      cachedAccountStatusToken !==
        playerAccountSessionToken()
    ) {
      return "";
    }

    return String(
      cachedAccountStatus.nick || ""
    ).trim();
  }

  function accountOwnsReservation(
    reservation
  ) {
    const nick =
      cachedAccountNick();

    if (
      !nick ||
      !reservation ||
      !reservation.nick
    ) {
      return false;
    }

    return (
      normalizedPlayerNick(nick) ===
      normalizedPlayerNick(
        reservation.nick
      )
    );
  }

  function ownsReservation(
    recipe,
    reservation
  ) {
    if (!reservation) {
      return false;
    }

    // v20.15 — zalogowane konto tego samego nicku
    // może obsłużyć rezerwację na każdym urządzeniu.
    if (
      accountOwnsReservation(
        reservation
      )
    ) {
      return true;
    }

    // Dla niezalogowanych zachowujemy dotychczasowy
    // mechanizm urządzenia / ownerToken.
    const owner =
      reservationOwnerFor(recipe);

    if (!owner) {
      return false;
    }

    return (
      normalizedPlayerNick(
        owner.nick
      ) ===
      normalizedPlayerNick(
        reservation.nick
      )
    );
  }

  function makeRecipeNonce() {
    if (
      globalThis.crypto &&
      typeof globalThis.crypto.randomUUID ===
        "function"
    ) {
      return globalThis.crypto
        .randomUUID()
        .replace(/-/g,"");
    }

    const bytes =
      new Uint8Array(24);

    globalThis.crypto
      .getRandomValues(bytes);

    return Array
      .from(
        bytes,
        value =>
          value
            .toString(16)
            .padStart(2,"0")
      )
      .join("");
  }

  function recipeReservationFor(r) {
    return recipeReservations[
      key(r.baza,r.drozdze,r.woda,r.program)
    ] || null;
  }

  function reservationClock(expiresAt) {
    const date = new Date(Number(expiresAt));
    if (!Number.isFinite(date.getTime())) return "";
    return date.toLocaleTimeString("pl-PL", {
      hour:"2-digit",
      minute:"2-digit"
    });
  }

  function showRecipeActionNotice(
    message,
    type="info"
  ) {
    let box =
      document.getElementById(
        "recipe-action-notice"
      );

    if (!box) {
      box =
        document.createElement(
          "div"
        );

      box.id =
        "recipe-action-notice";

      box.className =
        "recipe-action-notice";

      document.body.appendChild(
        box
      );
    }

    box.dataset.type =
      type;

    box.textContent =
      message;

    box.hidden =
      false;

    clearTimeout(
      showRecipeActionNotice.timer
    );

    if (
      type !== "loading"
    ) {
      showRecipeActionNotice.timer =
        setTimeout(
          () => {
            box.hidden = true;
          },
          2400
        );
    }
  }


  async function reserveUnknownRecipe(recipe) {
    if (!backendConfigured()) {
      window.alert(
        "Backend nie jest skonfigurowany."
      );
      return;
    }

    const accountNick =
      cachedAccountNick();

    let cleanNick = "";

    if (accountNick) {
      const accepted =
        window.confirm(
          "Zarezerwować tę receptę?\n\n" +
          `Rezerwacja zostanie przypisana do ${accountNick} na 24 godziny.`
        );

      if (!accepted) {
        return;
      }

      cleanNick =
        accountNick;

    } else {
      const savedNick =
        localStorage.getItem(
          NICK_KEY
        ) || "";

      const nick =
        window.prompt(
          "Kto rezerwuje tę recepturę na 24 godziny?",
          savedNick
        );

      if (nick === null) {
        return;
      }

      cleanNick =
        String(nick || "")
          .trim();

      if (!cleanNick) {
        window.alert(
          "Podaj nick."
        );
        return;
      }

      localStorage.setItem(
        NICK_KEY,
        cleanNick
      );
    }

    showRecipeActionNotice(
      "⏳ Rezerwuję recepturę...",
      "loading"
    );

    try {
      const owner =
        reservationOwnerFor(
          recipe
        );

      const nonce = makeRecipeNonce();

      criticalOperationStart(
        "🔬 Rezerwuję recepturę…",
        "Zapisuję rezerwację i czekam na potwierdzenie serwera."
      );
      const result=await cloudflareApi("/distillery/reservations",{
        method:"POST",
        token:playerAccountSessionToken()?await cloudflareEnsureSession():"",
        body:{requestId:nonce,baza:recipe.baza,drozdze:recipe.drozdze,woda:recipe.woda,program:recipe.program,nick:cleanNick,ownerToken:owner&&owner.token||""}
      });
      if (result.ownerToken) saveReservationOwner(recipe,result.ownerToken,result.reservation);
      showRecipeActionNotice(result.message||"✅ Receptura zarezerwowana na 24 godziny.","success");
      achievementTrack(["distillery_reserve"]);
      await fetchApprovedRecipes({force:true});

    } catch (err) {
      const message =
        err &&
        err.message
          ? err.message
          : "Nie udało się zarezerwować receptury.";

      showRecipeActionNotice(
        "❌ " + message,
        "error"
      );

      window.alert(message);
    } finally {
      criticalOperationFinish();
    }
  }

  async function submitReservedRecipe(
    recipe,
    reservation
  ) {
    const owner =
      reservationOwnerFor(recipe);

    const accountOwner =
      accountOwnsReservation(
        reservation
      );

    if (
      !ownsReservation(
        recipe,
        reservation
      )
    ) {
      window.alert(
        "Wynik może wprowadzić tylko urządzenie, które utworzyło rezerwację, " +
        "albo zalogowane konto gracza przypisanego do tej rezerwacji."
      );
      return;
    }

    const raw =
      window.prompt(
        "Wpisz wynik tej receptury w litrach:",
        ""
      );

    if (raw === null) return;

    const litry =
      Number(
        String(raw)
          .trim()
          .replace(/\s+/g,"")
          .replace(",",".")
      );

    if (
      !Number.isFinite(litry) ||
      litry <= 0 ||
      litry > 50
    ) {
      window.alert(
        "Podaj poprawny wynik w litrach."
      );
      return;
    }

    if (
      !window.confirm(
        `Wysłać wynik ${fmt(litry)} l do weryfikacji?\n\n` +
        `${displayName(recipe.baza)} · ` +
        `${displayName(recipe.drozdze)} · ` +
        `${displayName(recipe.woda)} · P${recipe.program}`
      )
    ) {
      return;
    }

    const nonce =
      makeRecipeNonce();

    showRecipeActionNotice(
      "⏳ Wysyłam wynik...",
      "loading"
    );

    criticalOperationStart(
      "🧪 Wysyłam wynik receptury…",
      "Zapisuję wynik i czekam na potwierdzenie serwera."
    );

    try {
      const result=await cloudflareApi("/distillery/reservations/submit",{
        method:"POST",
        token:playerAccountSessionToken()?await cloudflareEnsureSession():"",
        body:{requestId:nonce,baza:recipe.baza,drozdze:recipe.drozdze,woda:recipe.woda,program:recipe.program,litry,ownerToken:owner&&owner.token||""}
      });
      if (!result||!result.ok) throw new Error(result&&result.error||"Nie udało się wysłać wyniku.");
      showRecipeActionNotice("✅ Wynik został wysłany do weryfikacji.","success");
      achievementTrack(["distillery_result"]);
      await fetchApprovedRecipes({force:true});

    } catch (err) {
      const message =
        err && err.message
          ? err.message
          : "Nie udało się wysłać wyniku.";

      showRecipeActionNotice(
        "❌ " + message,
        "error"
      );

      window.alert(message);
    } finally {
      criticalOperationFinish();
    }
  }



  // ============================================================
  // v21.00 — Destylarnia: eksperymentalny model danych
  // Osobny model log-additive dla każdego programu. Nie próbuje
  // odtwarzać ukrytych współczynników backendu gry.
  // ============================================================
  let distilleryModelCache = null;
  let distilleryModelCacheSignature = "";

  function distillerySolveLinearSystem(matrix, vector) {
    const n = vector.length;
    const a = matrix.map((row,i) => row.slice().concat([vector[i]]));

    for (let col=0; col<n; col++) {
      let pivot = col;
      for (let row=col+1; row<n; row++) {
        if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
      }
      if (Math.abs(a[pivot][col]) < 1e-10) return null;
      if (pivot !== col) [a[pivot],a[col]] = [a[col],a[pivot]];

      const div = a[col][col];
      for (let j=col; j<=n; j++) a[col][j] /= div;

      for (let row=0; row<n; row++) {
        if (row === col) continue;
        const factor = a[row][col];
        if (!factor) continue;
        for (let j=col; j<=n; j++) a[row][j] -= factor * a[col][j];
      }
    }

    return a.map(row => row[n]);
  }

  function distilleryWeightedRidge(X, y, weights, lambda=0.015) {
    if (!X.length) return null;
    const p = X[0].length;
    const xtx = Array.from({length:p},() => Array(p).fill(0));
    const xty = Array(p).fill(0);

    for (let i=0; i<X.length; i++) {
      const w = Math.max(0.0001,Number(weights[i]) || 1);
      for (let r=0; r<p; r++) {
        xty[r] += w * X[i][r] * y[i];
        for (let c=0; c<p; c++) xtx[r][c] += w * X[i][r] * X[i][c];
      }
    }
    for (let i=1; i<p; i++) xtx[i][i] += lambda;
    xtx[0][0] += 1e-8;
    return distillerySolveLinearSystem(xtx,xty);
  }

  function distilleryMedian(values) {
    if (!values.length) return 0;
    const sorted = values.slice().sort((a,b)=>a-b);
    const mid = Math.floor(sorted.length/2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
  }

  function distilleryFitProgram(rows, program) {
    const data = rows.filter(row => Number(row.program) === Number(program) && Number(row.litry) > 0);
    if (data.length < 8) return null;

    const bases = [...new Set(data.map(r=>r.baza))].sort((a,b)=>String(a).localeCompare(String(b),"pl"));
    const yeasts = [...new Set(data.map(r=>r.drozdze))].sort((a,b)=>String(a).localeCompare(String(b),"pl"));
    const waters = [...new Set(data.map(r=>r.woda))].sort((a,b)=>String(a).localeCompare(String(b),"pl"));
    if (!bases.length || !yeasts.length || !waters.length) return null;

    const baseRef = bases[0], yeastRef = yeasts[0], waterRef = waters[0];
    const featureNames = ["intercept"]
      .concat(bases.slice(1).map(x=>`b:${x}`))
      .concat(yeasts.slice(1).map(x=>`y:${x}`))
      .concat(waters.slice(1).map(x=>`w:${x}`));

    const vectorFor = row => {
      const x = [1];
      bases.slice(1).forEach(v=>x.push(row.baza===v ? 1 : 0));
      yeasts.slice(1).forEach(v=>x.push(row.drozdze===v ? 1 : 0));
      waters.slice(1).forEach(v=>x.push(row.woda===v ? 1 : 0));
      return x;
    };

    const X = data.map(vectorFor);
    const y = data.map(r=>Math.log(Number(r.litry)));
    let weights = data.map(()=>1);
    let beta = null;

    for (let iteration=0; iteration<4; iteration++) {
      beta = distilleryWeightedRidge(X,y,weights);
      if (!beta) return null;
      const residuals = y.map((target,i) => target - X[i].reduce((sum,v,j)=>sum+v*beta[j],0));
      const center = distilleryMedian(residuals);
      const mad = distilleryMedian(residuals.map(v=>Math.abs(v-center))) || 0.02;
      const scale = Math.max(0.015,1.4826*mad);
      const huber = 1.5*scale;
      weights = residuals.map(r => {
        const d = Math.abs(r-center);
        return d <= huber ? 1 : huber/Math.max(d,1e-9);
      });
    }

    const predictRaw = row => Math.exp(vectorFor(row).reduce((sum,v,j)=>sum+v*beta[j],0));
    const errors = data.map(row=>Number(row.litry)-predictRaw(row));
    const abs = errors.map(Math.abs);
    const mae = abs.reduce((a,b)=>a+b,0)/abs.length;
    const rmse = Math.sqrt(errors.reduce((a,b)=>a+b*b,0)/errors.length);

    const counts = {
      base:Object.fromEntries(bases.map(v=>[v,data.filter(r=>r.baza===v).length])),
      yeast:Object.fromEntries(yeasts.map(v=>[v,data.filter(r=>r.drozdze===v).length])),
      water:Object.fromEntries(waters.map(v=>[v,data.filter(r=>r.woda===v).length]))
    };

    return {program,dataCount:data.length,bases,yeasts,waters,baseRef,yeastRef,waterRef,featureNames,beta,mae,rmse,counts,predictRaw};
  }

  function distilleryBuildExperimentalModel(recipes) {
    const rows = (recipes || []).filter(r=>Number.isFinite(Number(r.litry)) && Number(r.litry)>0);
    const signature = rows
      .map(r=>`${key(r.baza,r.drozdze,r.woda,r.program)}=${Number(r.litry).toFixed(4)}`)
      .sort()
      .join(";");

    if (distilleryModelCache && signature === distilleryModelCacheSignature) return distilleryModelCache;

    const programs = {};
    PROGRAMS.forEach(program => {
      programs[program] = distilleryFitProgram(rows,program);
    });

    distilleryModelCacheSignature = signature;
    distilleryModelCache = {programs,knownCount:rows.length,createdAt:Date.now()};
    return distilleryModelCache;
  }

  function distilleryPredict(recipe, model) {
    const fit = model && model.programs ? model.programs[Number(recipe.program)] : null;
    if (!fit) return null;
    if (!fit.bases.includes(recipe.baza) || !fit.yeasts.includes(recipe.drozdze) || !fit.waters.includes(recipe.woda)) return null;

    const estimate = fit.predictRaw(recipe);
    if (!Number.isFinite(estimate) || estimate <= 0) return null;

    const support = Math.min(
      Number(fit.counts.base[recipe.baza]) || 0,
      Number(fit.counts.yeast[recipe.drozdze]) || 0,
      Number(fit.counts.water[recipe.woda]) || 0
    );
    const relError = fit.rmse / Math.max(estimate,0.01);
    let confidence = "niska";
    if (fit.dataCount >= 35 && support >= 8 && relError <= 0.10) confidence = "wysoka";
    else if (fit.dataCount >= 20 && support >= 4 && relError <= 0.18) confidence = "średnia";

    return {
      estimate,
      confidence,
      support,
      dataCount:fit.dataCount,
      mae:fit.mae,
      rmse:fit.rmse,
      uncertainty:Math.max(fit.rmse,fit.mae*1.25,0.03)
    };
  }

  function distilleryPredictionHtml(recipe, model, compact=false) {
    const prediction = distilleryPredict(recipe,model);
    if (!prediction) return compact ? "" : `<div class="distillery-estimate unavailable">🧪 Brak wystarczających danych do estymacji.</div>`;
    return `<div class="distillery-estimate confidence-${prediction.confidence}">
      <span class="distillery-estimate-main">🧪 Szacunek: <b>~${fmt(prediction.estimate)} l</b> · pewność ${escapeHtml(prediction.confidence)}</span>
      <span class="distillery-estimate-meta">P${recipe.program} · ${prediction.dataCount} wyników · wsparcie min. ${prediction.support}</span>
    </div>`;
  }

  function distilleryExperimentRecommendations(data, model) {
    const free = (data.unknown || []).filter(r=>!recipeReservationFor(r));
    const predicted = free
      .map(recipe=>({recipe,prediction:distilleryPredict(recipe,model)}))
      .filter(x=>x.prediction);
    if (!predicted.length) return [];

    const estimates = predicted.map(x=>x.prediction.estimate);
    const min = Math.min(...estimates), max = Math.max(...estimates);
    predicted.forEach(item => {
      const yieldScore = max>min ? (item.prediction.estimate-min)/(max-min) : 0.5;
      const infoScore = 1/Math.sqrt(Math.max(1,item.prediction.support));
      const confidenceBonus = item.prediction.confidence === "niska" ? 0.12 : 0;
      item.score = 0.62*yieldScore + 0.38*infoScore + confidenceBonus;
    });
    predicted.sort((a,b)=>b.score-a.score || b.prediction.estimate-a.prediction.estimate);

    const selected = [];
    const signatures = new Set();
    for (const item of predicted) {
      const trioSig = `${item.recipe.baza}|${item.recipe.drozdze}|${item.recipe.woda}`;
      // Trzy rekomendacje mają badać trzy różne zestawy składników.
      // Program nadal wpływa na model/wynik, ale nie chcemy zajmować całej
      // listy prawie tym samym trio tylko na innych programach.
      if (signatures.has(trioSig)) continue;
      selected.push(item);
      signatures.add(trioSig);
      if (selected.length >= 3) break;
    }
    return selected;
  }

  function renderDistilleryExperimentalModel(data) {
    const host = el("distillery-experiment-recommendations");
    if (!host) return;
    const model = distilleryBuildExperimentalModel(data.recipes);
    const recommendations = distilleryExperimentRecommendations(data,model);
    const fits = PROGRAMS.map(p=>model.programs[p]).filter(Boolean);
    const meanRmse = fits.length ? fits.reduce((sum,f)=>sum+f.rmse,0)/fits.length : null;

    host.innerHTML = `
      <div class="distillery-model-head">
        <div>
          <strong>🧪 Eksperymentalny model Destylarni</strong>
          <div class="distillery-model-meta">${model.knownCount} potwierdzonych wyników${meanRmse!=null ? ` · RMSE ~${fmt(meanRmse)} l` : ""}</div>
        </div>
        <span class="distillery-model-badge">estymacja</span>
      </div>
      <details class="distillery-model-info">
        <summary>Jak czytać rekomendacje?</summary>
        <div>Model uczy zależności składników osobno dla każdego programu. Wynik jest estymacją z danych gangu, nie ukrytym wzorem gry.</div>
      </details>
      ${recommendations.length ? `
        <div class="distillery-recommendation-grid">
          ${recommendations.map((item,index)=>`
            <button type="button" class="distillery-recommendation" data-distillery-recommend="${escapeHtml(key(item.recipe.baza,item.recipe.drozdze,item.recipe.woda,item.recipe.program))}">
              <span class="distillery-rec-top">
                <b>${index===0 ? "🎯 Najciekawszy test" : "🔬 Warto zbadać"}</b>
                <span class="distillery-confidence">${escapeHtml(item.prediction.confidence)}</span>
              </span>
              <span class="distillery-rec-yield">~${fmt(item.prediction.estimate)} l</span>
              <span class="distillery-rec-recipe">
                <strong>${escapeHtml(displayName(item.recipe.baza))}</strong>
                <span>P${item.recipe.program}</span>
                <span>${escapeHtml(displayName(item.recipe.drozdze))}</span>
                <span>${escapeHtml(displayName(item.recipe.woda))}</span>
              </span>
              <small>${item.prediction.support <= 4 ? "Mało danych — pomiar mocno poprawi model." : "Dobry szacunek i wartościowy nowy pomiar."}</small>
            </button>`).join("")}
        </div>` : `<div class="empty">Za mało danych do bezpiecznej rekomendacji.</div>`}
    `;

    host.querySelectorAll("[data-distillery-recommend]").forEach(button=>{
      button.addEventListener("click",()=>{
        const recipe = (data.unknown || []).find(r=>key(r.baza,r.drozdze,r.woda,r.program)===button.dataset.distilleryRecommend);
        if (recipe) reserveUnknownRecipe(recipe);
      });
    });
    return model;
  }


  function renderUnknown(data) {

    const allUnknown = data.unknown;

    const inProgress = allUnknown
      .filter(recipe => Boolean(recipeReservationFor(recipe)));

    const freeAll = allUnknown
      .filter(recipe => !recipeReservationFor(recipe));

    setupUnknownRecipeFilters();

    const experimentalModel =
      renderDistilleryExperimentalModel(data) ||
      distilleryBuildExperimentalModel(data.recipes);

    const unknownBase =
      el("unknown-filter-base")?.value || "";
    const unknownYeast =
      el("unknown-filter-yeast")?.value || "";
    const unknownWater =
      el("unknown-filter-water")?.value || "";
    const unknownProgram =
      el("unknown-filter-program")?.value || "";

    const free = freeAll.filter(recipe =>
      (!unknownBase || recipe.baza === unknownBase) &&
      (!unknownYeast || recipe.drozdze === unknownYeast) &&
      (!unknownWater || recipe.woda === unknownWater) &&
      (!unknownProgram || String(recipe.program) === unknownProgram)
    );

    const unknownSummary =
      el("unknown-filter-summary");

    if (unknownSummary) {
      unknownSummary.textContent =
        `Pokazano ${free.length} z ${freeAll.length} wolnych nieodkrytych recept.`;
    }

    const researchList = el("research-list");

    if (researchList) {
      researchList.innerHTML =
        inProgress.length
          ? inProgress.map(recipe => {
              const reservation = recipeReservationFor(recipe);

              const isOwner =
                ownsReservation(
                  recipe,
                  reservation
                );

              const isSubmitted =
                String(
                  reservation.state ||
                  "reserved"
                ) === "submitted";

              const canEnterResult =
                isOwner &&
                !isSubmitted;

              const reservationNeedsAttention=
                canEnterResult &&
                Number(reservation.expiresAt||0)>Date.now() &&
                (Number(reservation.expiresAt||0)-Date.now()<=60*60*1000||experimentalUiTest("distillerySoon"));

              return `
                <article
                  class="unknown-card research-card ${
                    isSubmitted
                      ? "research-submitted"
                      : isOwner
                        ? "research-owned"
                        : "research-waiting"
                  }"
                  ${
                    canEnterResult
                      ? `data-owned-research="${escapeHtml(key(recipe.baza,recipe.drozdze,recipe.woda,recipe.program))}" style="cursor:pointer"`
                      : ""
                  }>
                  ${reservationNeedsAttention?'<span class="experimental-card-attention" aria-label="Rezerwacja kończy się w ciągu godziny">!</span>':""}
                  <div>
                    <strong>${displayName(recipe.baza)}</strong>
                    <small>
                      ${displayName(recipe.drozdze)} ·
                      ${displayName(recipe.woda)} ·
                      P${recipe.program}
                    </small>
                  </div>

                  ${distilleryPredictionHtml(recipe,experimentalModel,true)}

                  ${
                    recipe.interesting
                      ? `
                          <div class="hint">
                            ⭐ Interesująca do zbadania
                            <br>
                            <span>
                              Inny program tej trójki:
                              do ${fmt(recipe.trioMax)} l
                            </span>
                          </div>
                        `
                      : ""
                  }

                  <div class="research-status">
                    ${
                      isSubmitted
                        ? (
                            isOwner
                              ? `📨 <b>Wynik wprowadzony</b> · ${reservation.submittedLiters != null ? `${fmt(Number(reservation.submittedLiters))} l · ` : ""}oczekuje na akceptację`
                              : `📨 <b>${escapeHtml(reservation.nick)}</b> wprowadził wynik · oczekuje na akceptację`
                          )
                        : (
                            isOwner
                              ? `🧪 <b>Oczekuje na wynik</b> · Twoja rezerwacja · kliknij, aby wprowadzić wynik · do ${reservationClock(reservation.expiresAt)}`
                              : `⏳ <b>Oczekuje na wynik</b> · ${escapeHtml(reservation.nick)} bada tę recepturę · do ${reservationClock(reservation.expiresAt)}`
                          )
                    }
                  </div>
                </article>
              `;
            }).join("")
          : (
              approvedRecipesRequestState === "loading"
                ? `<div class="empty">⏳ Sprawdzam aktualne badania...</div>`
                : approvedRecipesRequestState === "error"
                  ? `<div class="empty">⚠️ Nie udało się potwierdzić aktualnych badań. Użyj Odśwież.</div>`
                  : `<div class="empty">Aktualnie żadna receptura nie jest zarezerwowana.</div>`
            );
    }

    if (researchList) {
      researchList
        .querySelectorAll(
          "[data-owned-research]"
        )
        .forEach(card => {
          card.addEventListener(
            "click",
            () => {
              const recipeKey =
                card.dataset
                  .ownedResearch;

              const recipe =
                inProgress.find(
                  item =>
                    key(
                      item.baza,
                      item.drozdze,
                      item.woda,
                      item.program
                    ) === recipeKey
                );

              if (!recipe) return;

              submitReservedRecipe(
                recipe,
                recipeReservationFor(recipe)
              );
            }
          );
        });
    }

    const unknownList = el("unknown-list");

    if (unknownList) {
      unknownList.innerHTML =
        free.length
          ? free.map((recipe,index) => `
              <article
                class="unknown-card ${recipe.interesting ? "interesting" : ""}"
                data-reserve-index="${index}"
                style="cursor:pointer"
                title="Kliknij, aby zarezerwować recepturę na 24 godziny">

                <div>
                  <strong>${displayName(recipe.baza)}</strong>
                  <small>
                    ${displayName(recipe.drozdze)} ·
                    ${displayName(recipe.woda)} ·
                    P${recipe.program}
                  </small>
                </div>

                ${distilleryPredictionHtml(recipe,experimentalModel,true)}

                ${
                  recipe.interesting
                    ? `
                        <div class="hint">
                          ⭐ Interesująca do zbadania
                          <br>
                          <span>
                            Inny program tej trójki:
                            do ${fmt(recipe.trioMax)} l
                          </span>
                        </div>
                      `
                    : ""
                }

                <div class="muted" style="margin-top:7px">
                  🔓 Wolna · kliknij, aby zaklepać na 24 h
                </div>
              </article>
            `).join("")
          : `<div class="empty">Brak wolnych nieodkrytych receptur dla wybranych składników.</div>`;

      unknownList
        .querySelectorAll("[data-reserve-index]")
        .forEach(card => {
          card.addEventListener("click", () => {
            const recipe = free[Number(card.dataset.reserveIndex)];
            if (recipe) reserveUnknownRecipe(recipe);
          });
        });
    }
  }

  function renderProgress(data) {

    const globalKnown =
      data.recipes
        .filter(x => x.litry !== null)
        .length;

    const globalPct =
      globalKnown /
      data.recipes.length *
      100;

    const availPct =
      data.avail.length
        ? data.known.length /
          data.avail.length *
          100
        : 0;

    el("progress-body").innerHTML = `

      <div class="stat-grid">

        <div class="stat">
          <span>Znane</span>
          <strong>
            ${globalKnown} /
            ${data.recipes.length}
          </strong>
        </div>

        <div class="stat">
          <span>Nieodkryte</span>
          <strong>
            ${data.recipes.length-globalKnown}
          </strong>
        </div>

        <div class="stat">
          <span>Postęp</span>
          <strong>
            ${globalPct.toFixed(1).replace(".",",")}%
          </strong>
        </div>

        <div class="stat">
          <span>Dostępne</span>
          <strong>
            ${data.known.length} /
            ${data.avail.length}
          </strong>
        </div>

      </div>

      <h3>Cała baza</h3>

      <div class="progress">
        <div style="width:${globalPct}%"></div>
      </div>

      <h3>Twoje dostępne składniki</h3>

      <div class="progress">
        <div style="width:${availPct}%"></div>
      </div>

      <p class="muted">
        Nieodkryte receptury:
        <b>${data.unknown.length}</b>
      </p>

      <p class="muted">
        Zatwierdzone wyniki pobrane z serwera:
        <b>${Object.keys(remoteApproved).length}</b>
      </p>

      <h3>🏆 Ranking odkrywców</h3>

      <div>
        ${
          recipeRanking.length
            ? recipeRanking.slice(0,15).map((item,index) => `
                <div style="
                  display:flex;
                  justify-content:space-between;
                  gap:10px;
                  padding:6px 8px;
                  margin-bottom:4px;
                  border:1px solid #e1d4bc;
                  border-radius:7px;
                  background:#fffdf8;
                ">
                  <span>
                    <b>${index + 1}.</b>
                    ${escapeHtml(item.nick)}
                  </span>
                  <b>${Number(item.count) || 0}</b>
                </div>
              `).join("")
            : `<div class="empty">Brak zaakceptowanych odkryć do rankingu.</div>`
        }
      </div>

      <p class="muted">
        Ranking liczy unikalne receptury. Duplikaty i późniejsze korekty nie dodają kolejnego punktu.
      </p>

    `;
  }

  function renderMap() {
    const container = el("map-list");
    if (!container) return;

    const markers =
      MAP
        .map(([district,action,icon]) => {
          const position = MAP_POSITIONS[district];
          if (!position) return "";
          const known = Boolean(action);
          return `
            <div
              style="
                position:absolute;
                left:${position.x}%;
                top:${position.y}%;
                transform:translate(-50%,0);
                z-index:2;
                padding:2px 5px;
                border-radius:6px;
                background:${known ? "rgba(255,248,230,.92)" : "rgba(255,238,238,.94)"};
                border:1px solid ${known ? "rgba(95,70,40,.55)" : "rgba(180,80,80,.65)"};
                box-shadow:0 1px 3px rgba(0,0,0,.25);
                font-size:10px;
                font-weight:700;
                line-height:1.15;
                white-space:nowrap;
                color:${known ? "#3d3022" : "#9a2f2f"};
                pointer-events:none;
              ">
              ${icon} ${escapeHtml(action || "Nieodkryte")}
            </div>`;
        })
        .join("");

    container.innerHTML = `
      <div style="max-width:420px;margin:0 auto">
        <div style="position:relative;width:100%">
          <img
            src="mapa-warszawa.png"
            alt="Mapa dzielnic"
            style="display:block;width:100%;height:auto;border-radius:8px">
          ${markers}
        </div>

        <div style="
          margin-top:12px;
          padding:8px 10px;
          border-radius:8px;
          background:#f8f0df;
          border:1px solid #d8c49f;
          font-size:12px;
          line-height:1.5;
          text-align:center">
          ⚪ Neutralny &nbsp;·&nbsp; 🙏 Błagalny &nbsp;·&nbsp;
          🤝 Przyjacielski &nbsp;·&nbsp; ⚔️ Agresywny
        </div>
      </div>

      <div class="map-route-planner">
        <strong>🧭 Planer przejazdu przez wszystkie dzielnice</strong>
        <p class="muted" style="margin:5px 0 9px">
          Normal minimalizuje sumę czasów. VIP liczy realne czekanie jako
          <b>max(0, czas − ${MAP_VIP_FREE_MINUTES} min)</b> i może celowo wracać przez odwiedzone dzielnice.
        </p>
        <div class="map-route-controls">
          <label>
            <span>📍 Jestem tutaj</span>
            <select id="map-route-start">
              ${MAP_ROUTE_DISTRICTS.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")}
            </select>
          </label>
          <div class="map-mode-switch">
            <button type="button" data-map-mode="normal">Normal</button>
            <button type="button" data-map-mode="vip" class="active">💎 VIP</button>
          </div>
        </div>
        <div id="map-route-result" class="map-route-result"></div>
      </div>`;

    const startSelect = el("map-route-start");
    if (startSelect) {
      const preferred =
        localStorage.getItem("menelwars_map_start_v1") || "Wilanów";
      if (MAP_ROUTE_DISTRICTS.includes(preferred)) startSelect.value = preferred;
      startSelect.addEventListener("change",() => {
        localStorage.setItem("menelwars_map_start_v1",startSelect.value);
        if (mapEasterSessionActive) {
          mapEasterVisitedDistricts.add(startSelect.value);
          if (MAP_ROUTE_DISTRICTS.every(name=>mapEasterVisitedDistricts.has(name))) {
            mapEasterSessionActive = false;
            achievementTrack(["easter_all_districts"]);
          }
        }
        mapRenderRouteResult();
      });
    }

    container.querySelectorAll("[data-map-mode]").forEach(button => {
      button.addEventListener("click",() => {
        mapRouteMode = button.dataset.mapMode === "normal" ? "normal" : "vip";
        container.querySelectorAll("[data-map-mode]").forEach(item => {
          item.classList.toggle("active",item.dataset.mapMode === mapRouteMode);
        });
        mapRenderRouteResult();
      });
    });

    mapRenderRouteResult();
  }

  function renderAll() {

    renderPremium();

    const data = compute();

    renderTop(data);
    renderAllAvailableRecipes(data);
    renderUnknown(data);
    renderProgress(data);
    updateSubmissionInfo();
  }


  // ============================================================
  // FORMULARZ ZGŁOSZENIA
  // ============================================================

  function fillSelect(id, values) {

  el(id).innerHTML =
    values
      .map(
        v =>
          `<option value="${v}">${displayName(v)}</option>`
      )
      .join("");
}

  function setupSubmissionForm() {

    fillSelect(
      "submit-base",
      D.bases
    );

    fillSelect(
      "submit-yeast",
      D.yeasts
    );

    fillSelect(
      "submit-water",
      D.waters
    );

    fillSelect(
      "submit-program",
      PROGRAMS.map(String)
    );

    el("submit-nick").value =
      localStorage.getItem(NICK_KEY) || "";

    [
      "submit-base",
      "submit-yeast",
      "submit-water",
      "submit-program"
    ].forEach(id => {

      el(id).addEventListener(
        "change",
        updateSubmissionInfo
      );
    });

    el("submit-nick")
      .addEventListener(
        "change",
        () => {

          localStorage.setItem(
            NICK_KEY,
            el("submit-nick").value.trim()
          );
        }
      );

    el("submit-form")
      .addEventListener(
        "submit",
        submitRecipe
      );

    if (!backendConfigured()) {

      el("submit-status").innerHTML = `
        <div class="server-warning">
          ⚠️ Administrator nie skonfigurował jeszcze adresu serwera zgłoszeń.
        </div>
      `;
    }

    updateSubmissionInfo();
  }

  function selectedSubmissionKey() {

    return key(
      el("submit-base").value,
      el("submit-yeast").value,
      el("submit-water").value,
      Number(el("submit-program").value)
    );
  }

  function currentKnownValue(k) {

    // Jedno wspólne źródło prawdy dla interfejsu receptur:
    // 1) wynik zatwierdzony na serwerze ma pierwszeństwo,
    // 2) jeśli serwer nie ma jeszcze tej receptury, używamy
    //    wbudowanej bazy D.known.
    // To jest ta sama zasada, której używa allRecipes().
    if (
      Object.prototype
        .hasOwnProperty
        .call(remoteApproved,k)
    ) {
      return Number(remoteApproved[k]);
    }

    if (
      Object.prototype
        .hasOwnProperty
        .call(D.known,k)
    ) {
      return Number(D.known[k]);
    }

    return null;
  }

  function updateSubmissionInfo() {

    const info = el("submit-info");

    if (!info) return;

    const k =
      selectedSubmissionKey();

    const knownValue =
      currentKnownValue(k);

    if (knownValue === null) {

      info.className =
        "submit-info unknown-recipe";

      info.innerHTML =
        "🔬 Ta receptura jest obecnie <b>nieodkryta</b>.";

    } else {

      info.className =
        "submit-info known-recipe";

      info.innerHTML =
        "ℹ️ Aktualny znany wynik tej receptury: " +
        "<b>" +
        fmt(knownValue) +
        " l</b>. " +
        "Możesz wysłać korektę do weryfikacji.";
    }
  }

  async function submitRecipe(event) {

    event.preventDefault();

    const status =
      el("submit-status");

    const nick =
      el("submit-nick").value.trim();

    const litryRaw =
  	el("submit-liters").value.trim();

	const litry =
  		Number(
    			litryRaw
      				.replace(/\s+/g, "")
      				.replace(",", ".")
  	);

    if (!nick) {

      status.textContent =
        "Podaj nick.";

      return;
    }

    if (
      !Number.isFinite(litry) ||
      litry <= 0
    ) {

      status.textContent =
        "Podaj poprawną liczbę litrów.";

      return;
    }

    if (!backendConfigured()) {

      status.textContent =
        "Serwer zgłoszeń nie jest jeszcze skonfigurowany.";

      return;
    }

    localStorage.setItem(
      NICK_KEY,
      nick
    );

    const payload = {

      nick,

      baza:
        el("submit-base").value,

      drozdze:
        el("submit-yeast").value,

      woda:
        el("submit-water").value,

      program:
        Number(
          el("submit-program").value
        ),

      litry,

      uwagi:
        el("submit-notes").value.trim()
    };

    status.textContent =
      "Wysyłanie...";

    const nonce = makeRecipeNonce();

    criticalOperationStart(
      "🧪 Wysyłam recepturę…",
      "Zapisuję zgłoszenie i czekam na potwierdzenie serwera."
    );

    try {
      const result=await cloudflareApi("/distillery/submissions",{
        method:"POST",
        token:playerAccountSessionToken()?await cloudflareEnsureSession():"",
        body:{requestId:nonce,items:[{...payload,uwagi:payload.uwagi||"Ręczne zgłoszenie z MenelWars Tools."}]}
      });
      if (Number(result.insertedCount) > 0) {
        status.innerHTML =
          "✅ Zgłoszenie wysłane do weryfikacji.";
      } else if (Number(result.skippedKnown) > 0) {
        status.innerHTML =
          "✅ Ten sam wynik jest już potwierdzony w bazie.";
      } else if (Number(result.skippedPending) > 0) {
        status.innerHTML =
          "ℹ️ Identyczne zgłoszenie już czeka na weryfikację.";
      } else {
        status.innerHTML =
          "✅ Zgłoszenie zostało sprawdzone przez serwer.";
      }

      el("submit-liters").value = "";
      el("submit-notes").value = "";
      if (Number(result.insertedCount)>0) achievementTrack(["distillery_result"]);
      await fetchApprovedRecipes({force:true});

    } catch (err) {
      status.textContent =
        err && err.message
          ? err.message
          : "Nie udało się wysłać zgłoszenia. Sprawdź internet.";
    } finally {
      criticalOperationFinish();
    }
  }


  // ============================================================
  // IMPORT WIELU WYNIKÓW Z „KOPIUJ DO EXCELA” W MENELWARS
  // ============================================================

  let recipeBatchPreviewRows = [];

  function recipeImportNormalizeLabel(value) {
    return String(value || "")
      .trim()
      .replace(/[„”]/g,'"')
      .replace(/\s+/g," ")
      .toLocaleLowerCase("pl-PL");
  }

  function recipeImportCanonical(value, type) {
    const raw = String(value || "").trim();
    const normalized = recipeImportNormalizeLabel(raw);

    const values =
      type === "base" ? D.bases :
      type === "yeast" ? D.yeasts :
      type === "water" ? D.waters : [];

    for (const internal of values) {
      if (
        recipeImportNormalizeLabel(internal) === normalized ||
        recipeImportNormalizeLabel(displayName(internal)) === normalized
      ) {
        return internal;
      }
    }

    const extra = {
      water: {
        "woda z kranu":"Kranówa",
        "woda kranowa":"Kranówa",
        "kranowa":"Kranówa"
      },
      base: {
        "cukier klasyczny":"Cukier",
        "zgniłe jabłko":"Jabłko"
      },
      yeast: {}
    };

    return extra[type] && extra[type][normalized]
      ? extra[type][normalized]
      : null;
  }

  function parseRecipeBatchText(text) {
    const lines = String(text || "")
      .split(/\r?\n/)
      .map(line => line.trimEnd())
      .filter(line => line.trim());

    const parsed = [];

    lines.forEach((line, index) => {
      const cols = line.split("\t").map(value => value.trim());

      if (
        index === 0 &&
        recipeImportNormalizeLabel(cols[0]).includes("nazwa składnika 1")
      ) {
        return;
      }

      if (cols.length !== 5) {
        parsed.push({
          line:index + 1,
          state:"invalid",
          error:"Nie udało się odczytać 5 kolumn. Wklej dane bezpośrednio z „Kopiuj do Excela”.",
          raw:line
        });
        return;
      }

      const baza = recipeImportCanonical(cols[0],"base");
      const drozdze = recipeImportCanonical(cols[1],"yeast");
      const woda = recipeImportCanonical(cols[2],"water");
      const program = Number(String(cols[3]).replace(/[^0-9]/g,""));
      const litry = Number(
        String(cols[4])
          .replace(/\s+/g,"")
          .replace(",",".")
      );

      const errors = [];
      if (!baza) errors.push(`nieznana baza: ${cols[0] || "—"}`);
      if (!drozdze) errors.push(`nieznane drożdże: ${cols[1] || "—"}`);
      if (!woda) errors.push(`nieznana woda: ${cols[2] || "—"}`);
      if (!PROGRAMS.includes(program)) errors.push(`nieprawidłowy program: ${cols[3] || "—"}`);
      if (!Number.isFinite(litry) || litry <= 0 || litry > 50) errors.push(`nieprawidłowy wynik: ${cols[4] || "—"}`);

      if (errors.length) {
        parsed.push({
          line:index + 1,
          state:"invalid",
          error:errors.join("; "),
          raw:line
        });
        return;
      }

      parsed.push({
        line:index + 1,
        baza,
        drozdze,
        woda,
        program,
        litry,
        recipeKey:key(baza,drozdze,woda,program),
        state:"pending"
      });
    });

    // Ta sama receptura z dwoma różnymi wynikami w jednym wklejeniu jest
    // niejednoznaczna — nie wysyłamy żadnego z nich automatycznie.
    const groups = new Map();
    parsed
      .filter(row => row.state === "pending")
      .forEach(row => {
        if (!groups.has(row.recipeKey)) groups.set(row.recipeKey,[]);
        groups.get(row.recipeKey).push(row);
      });

    groups.forEach(rows => {
      const values = [...new Set(rows.map(row => Number(row.litry).toFixed(6)))];

      if (values.length > 1) {
        rows.forEach(row => {
          row.state = "invalid";
          row.error = "Ta sama receptura występuje w tym imporcie z różnymi wynikami.";
        });
        return;
      }

      rows.forEach((row, rowIndex) => {
        if (rowIndex > 0) {
          row.state = "batchDuplicate";
          return;
        }

        const known = currentKnownValue(row.recipeKey);

        if (known !== null && Math.abs(known - row.litry) <= 0.000001) {
          row.state = "known";
          row.knownLiters = known;
        } else if (known !== null) {
          row.state = "correction";
          row.knownLiters = known;
        } else {
          row.state = "new";
          row.knownLiters = null;
        }
      });
    });

    return parsed;
  }

  function recipeBatchStateLabel(row) {
    if (row.state === "new") return "🆕 Nowa receptura";
    if (row.state === "correction") return `⚠️ Korekta ${fmt(row.knownLiters)} → ${fmt(row.litry)} l`;
    if (row.state === "known") return "✅ Już znajduje się w bazie";
    if (row.state === "batchDuplicate") return "↪️ Powtórzenie w tym samym wklejeniu — pominięte";
    return "❌ " + (row.error || "Nieprawidłowy wiersz");
  }

  function renderRecipeBatchPreview() {
    const box = el("recipe-batch-preview-result");
    const submitButton = el("recipe-batch-submit");
    if (!box || !submitButton) return;

    const rows = recipeBatchPreviewRows;
    const sendable = rows.filter(row => row.state === "new" || row.state === "correction");
    const known = rows.filter(row => row.state === "known").length;
    const duplicates = rows.filter(row => row.state === "batchDuplicate").length;
    const invalid = rows.filter(row => row.state === "invalid").length;
    const corrections = rows.filter(row => row.state === "correction").length;
    const fresh = rows.filter(row => row.state === "new").length;

    // v20.33: importer działa jednym przyciskiem.
    // Drugi element zostaje ukryty tylko dla zgodności z istniejącym DOM.
    submitButton.hidden = true;

    if (!rows.length) {
      box.innerHTML = `<div class="submit-info unknown-recipe">Wklej co najmniej jeden wiersz danych z gry.</div>`;
      return;
    }

    box.innerHTML = `
      <div class="submit-info ${invalid ? "unknown-recipe" : "known-recipe"}">
        <b>Odczytano: ${rows.length}</b> ·
        🆕 ${fresh} nowych ·
        ⚠️ ${corrections} korekt ·
        ✅ ${known} już znanych ·
        ↪️ ${duplicates} powtórzeń ·
        ❌ ${invalid} błędnych
      </div>
      <div style="display:grid;gap:6px;margin-top:8px;max-height:360px;overflow:auto">
        ${rows.map(row => `
          <div style="border:1px solid #d8c7aa;border-radius:8px;padding:8px;background:#fffdf8">
            <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
              <div>
                <b>${row.baza ? escapeHtml(displayName(row.baza)) : `Wiersz ${row.line}`}</b>
                ${row.baza ? `<div class="muted">${escapeHtml(displayName(row.drozdze))} · ${escapeHtml(displayName(row.woda))} · P${row.program}</div>` : ""}
              </div>
              ${Number.isFinite(row.litry) ? `<strong>${fmt(row.litry)} l</strong>` : ""}
            </div>
            <div class="muted" style="margin-top:4px">${escapeHtml(recipeBatchStateLabel(row))}</div>
          </div>
        `).join("")}
      </div>
    `;
  }

  async function previewRecipeBatch() {
    const status = el("recipe-batch-status");
    const text = el("recipe-batch-text")?.value || "";

    recipeBatchPreviewRows = parseRecipeBatchText(text).slice(0,1000);
    renderRecipeBatchPreview();

    if (!recipeBatchPreviewRows.length) {
      if (status) status.textContent = "Nie znaleziono danych do importu.";
      return;
    }

    // Jedno kliknięcie: sprawdzamy dane i od razu wysyłamy
    // wszystkie nowe receptury oraz korekty.
    await submitRecipeBatch();
  }

    async function submitRecipeBatch() {
    const status = el("recipe-batch-status");
    const button = el("recipe-batch-preview");
    const nick = el("submit-nick")?.value.trim() || "";
    const items = recipeBatchPreviewRows
      .filter(row => row.state === "new" || row.state === "correction")
      .map(row => ({
        baza:row.baza,
        drozdze:row.drozdze,
        woda:row.woda,
        program:row.program,
        litry:row.litry
      }));

    if (!nick) {
      status.textContent = "Podaj nick w formularzu powyżej.";
      return;
    }

    if (!items.length) {
      const confirmedCount = recipeBatchPreviewRows.filter(
        row => row.state === "known" || row.state === "batchDuplicate"
      ).length;
      const invalidCount = recipeBatchPreviewRows.filter(
        row => row.state === "invalid"
      ).length;

      if (confirmedCount) {
        status.textContent =
          `✅ Sprawdzono ${confirmedCount} wyników — wszystkie poprawne pozycje są już w bazie.` +
          (invalidCount ? ` Pominięto ${invalidCount} błędnych.` : "");
        achievementTrack(["distillery_import"]);
      } else {
        status.textContent =
          "Nie znaleziono poprawnych nowych wyników ani korekt do wysłania.";
      }

      return;
    }

    if (!backendConfigured()) {
      status.textContent = "Serwer zgłoszeń nie jest jeszcze skonfigurowany.";
      return;
    }

    localStorage.setItem(NICK_KEY,nick);
    const nonce = makeRecipeNonce();
    button.disabled = true;
    status.textContent = "Wysyłanie paczki wyników...";

    criticalOperationStart(
      "📋 Wysyłam paczkę receptur…",
      "Zapisuję wyniki i czekam na potwierdzenie serwera."
    );

    try {
      const result=await cloudflareApi("/distillery/submissions",{
        method:"POST",
        token:playerAccountSessionToken()?await cloudflareEnsureSession():"",
        body:{requestId:nonce,items}
      });
      status.textContent =
        `✅ Zapisano ${Number(result.insertedCount)||0} zgłoszeń do weryfikacji. ` +
        `Pominięto: ${Number(result.skippedKnown)||0} już znanych, ` +
        `${Number(result.skippedPending)||0} już oczekujących. ` +
        (Number(result.rejectedCount) ? `Odrzucono ${Number(result.rejectedCount)} błędnych.` : "");

      el("recipe-batch-text").value = "";
      recipeBatchPreviewRows = [];
      renderRecipeBatchPreview();
      if (Number(result.insertedCount)>0) achievementTrack(["distillery_import"]);
      await fetchApprovedRecipes({force:true});

    } catch (err) {
      status.textContent = err && err.message
        ? err.message
        : "Nie udało się wysłać importu.";
    } finally {
      criticalOperationFinish();
      button.disabled = false;
    }
  }

  function setupRecipeBatchImport() {
    el("recipe-batch-preview")?.addEventListener("click",previewRecipeBatch);
  }


  // ============================================================
  // AUTOMATYCZNE POBIERANIE ZATWIERDZONYCH RECEPTUR
  // ============================================================

  let approvedRecipesInFlight = null;
  let approvedRecipesRequestState = "idle";
  let approvedRecipesFetchedAt = 0;
  let distilleryDataLoaded = false;
  let gardenDataLoaded = false;
  let mapModuleLoaded = false;
  let mapEasterVisitedDistricts = new Set();
  let mapEasterSessionActive = false;

  const moduleOpenInFlight = {
    distillery:null,
    garden:null,
    gang:Object.create(null),
    builds:null,
    map:null,
    account:null
  };

  function showModuleLoading(moduleName,title,text="Pobieram potrzebne dane...") {
    const titleEl = el("module-loading-title");
    const textEl = el("module-loading-text");

    if (titleEl) titleEl.textContent = title || "Ładowanie modułu...";
    if (textEl) textEl.textContent = text;

    showToolView("module-loading-view",moduleName);
  }

  function updateHomeAccountState(account) {
    const box = el("home-account-state");
    if (!box) return;

    if (account && account.nick) {
      box.className = "submit-info known-recipe";
      box.innerHTML =
        `✅ Zalogowano jako <b>${escapeHtml(account.nick)}</b>${account.admin ? (Number(account.adminTier)>=2 ? " · 🛠 Administrator T2" : " · 🛠 Administracja") : ""}.`;
    } else if (playerAccountSessionToken()) {
      box.className = "submit-info unknown-recipe";
      box.textContent = "⚠️ Nie udało się potwierdzić zapisanej sesji.";
    } else {
      box.className = "submit-info";
      box.textContent = "👤 Korzystasz bez logowania. Zaloguj się, aby uzyskać dostęp do funkcji wymagających Konta.";
    }
  }

  let moduleAccessPolicyCache = {
    distillery:false,
    garden:false,
    builds:false,
    map:false,market:false
  };

  let moduleAccessPolicyAt = 0;
  let moduleAccessPolicyInFlight = null;

  const MODULE_ACCESS_POLICY_TTL_MS =
    10 * 60 * 1000;

  async function fetchModuleAccessPolicy(
    options={}
  ) {
    const force = Boolean(options.force);
    const hasKnownPolicy = moduleAccessPolicyAt > 0;
    const isFresh =
      hasKnownPolicy &&
      Date.now() - moduleAccessPolicyAt < MODULE_ACCESS_POLICY_TTL_MS;

    if (!force && isFresh) {
      return moduleAccessPolicyCache;
    }

    // v21.00.3 — stale-while-revalidate. Po pierwszym poprawnym pobraniu
    // polityki kolejne kliknięcie nie czeka na sieć tylko dlatego, że minął TTL.
    if (!force && hasKnownPolicy) {
      if (!moduleAccessPolicyInFlight) {
        moduleAccessPolicyInFlight = (async () => {
          try {
            const payload = await cloudflareApi("/module-access-policy");
            if (payload && payload.ok && payload.policy) {
              moduleAccessPolicyCache = {
                distillery:Boolean(payload.policy.distillery),
                garden:Boolean(payload.policy.garden),
                builds:Boolean(payload.policy.builds),
                map:Boolean(payload.policy.map),market:Boolean(payload.policy.market)
              };
              moduleAccessPolicyAt = Date.now();
            }
          } catch (err) {
            console.warn("[MenelWars Tools] Odświeżenie ustawień dostępu w tle:",err);
          } finally {
            moduleAccessPolicyInFlight = null;
          }
          return moduleAccessPolicyCache;
        })();
      }
      moduleAccessPolicyInFlight.catch(() => {});
      return moduleAccessPolicyCache;
    }

    if (moduleAccessPolicyInFlight) {
      return moduleAccessPolicyInFlight;
    }

    moduleAccessPolicyInFlight = (async () => {
      try {
        const payload = await cloudflareApi("/module-access-policy");
        if (payload && payload.ok && payload.policy) {
          moduleAccessPolicyCache = {
            distillery:Boolean(payload.policy.distillery),
            garden:Boolean(payload.policy.garden),
            builds:Boolean(payload.policy.builds),
            map:Boolean(payload.policy.map),market:Boolean(payload.policy.market)
          };
          moduleAccessPolicyAt = Date.now();
        }
      } catch (err) {
        console.warn("[MenelWars Tools] Ustawienia dostępu do modułów:",err);
      } finally {
        moduleAccessPolicyInFlight = null;
      }
      return moduleAccessPolicyCache;
    })();

    return moduleAccessPolicyInFlight;
  }

  const MODULE_ACCESS_LABELS = {
    distillery:"Destylarnia",
    garden:"Ogród",
    builds:"PVP",
    map:"Mapa",market:"Giełda"
  };

  async function showModuleAccountGate(
    moduleName
  ) {
    await renderAccountView();

    showToolView(
      "account-view",
      "account"
    );

    const status =
      el("account-status");

    if (status) {
      status.textContent =
        `🔒 ${MODULE_ACCESS_LABELS[moduleName] || "Ten moduł"} wymaga zalogowanego Konta.`;
    }
  }

  async function ensureModuleAccess(
    moduleName,
    options={}
  ) {
    const policy =
      await fetchModuleAccessPolicy({
        force:Boolean(options.force)
      });

    if (
      !policy ||
      !policy[moduleName]
    ) {
      return true;
    }

    const token = playerAccountSessionToken();

    // Znane, wcześniej potwierdzone konto otwiera moduł natychmiast.
    // Odnowienie sesji odbywa się w tle; backend pozostaje autorytatywny.
    if (
      token &&
      cachedAccountStatus &&
      cachedAccountStatusToken === token
    ) {
      playerAccountStatus({force:false,strict:false}).catch(() => {});
      return true;
    }

    const account =
      await playerAccountStatus({
        force:Boolean(options.force),
        strict:true
      });

    if (account) {
      return true;
    }

    await showModuleAccountGate(
      moduleName
    );

    return false;
  }


  async function openDistilleryModule(
    target="optimizer-view",
    options={}
  ) {
    if(target==="distillery-admin-view"&&!cachedAccountStatus?.admin)return;
    // Natychmiastowa reakcja na klik. Kontrola dostępu może wymagać sieci,
    // więc loader musi pojawić się PRZED pierwszym await.
    if (!distilleryDataLoaded) {
      showModuleLoading(
        "distillery",
        "⚗ Ładowanie Destylarni...",
        "Pobieram aktualne receptury i rezerwacje."
      );
    }

    if (
      !(await ensureModuleAccess(
        "distillery",
        {force:false}
      ))
    ) {
      return;
    }

    const forceRefresh =
      Boolean(options.forceRefresh);

    // Stale-while-revalidate: jeśli dane już są, pokazujemy je bez czekania.
    // Świeży request nie może blokować przełączania podzakładek.
    if (distilleryDataLoaded) {
      showToolView(target,"distillery");

      if (forceRefresh && !moduleOpenInFlight.distillery) {
        moduleOpenInFlight.distillery = (async () => {
          await fetchApprovedRecipes({force:true});
          renderAll();
          distilleryDataLoaded = true;
        })();

        moduleOpenInFlight.distillery
          .catch(err => {
            console.warn("Nie udało się odświeżyć Destylarni w tle:",err);
          })
          .finally(() => {
            moduleOpenInFlight.distillery = null;
          });
      }

      return;
    }

    if (moduleOpenInFlight.distillery) {
      await moduleOpenInFlight.distillery;
      showToolView(target,"distillery");
      return;
    }

    moduleOpenInFlight.distillery = (async () => {
      await fetchApprovedRecipes({force:true});
      renderAll();
      distilleryDataLoaded = true;
    })();

    try {
      await moduleOpenInFlight.distillery;
    } finally {
      moduleOpenInFlight.distillery = null;
    }

    showToolView(target,"distillery");
  }

  async function openMapModule() {
    const startsNewMapSession = activeToolModule !== "map";
    if (!mapModuleLoaded) {
      showModuleLoading(
        "map",
        "🗺 Ładowanie mapy...",
        "Przygotowuję mapę i oznaczenia dzielnic."
      );
    }

    if (
      !(await ensureModuleAccess(
        "map",
        {force:false}
      ))
    ) {
      return;
    }

    if (mapModuleLoaded) {
      showToolView("map-view","map");
      if (startsNewMapSession) {
        mapEasterVisitedDistricts = new Set();
        mapEasterSessionActive = true;
      }
      achievementTrack(["map_open"]);
      return;
    }

    if (!moduleOpenInFlight.map) {
      moduleOpenInFlight.map = (async () => {
        renderMap();

        const image = el("map-list")?.querySelector("img");

        if (image && !image.complete) {
          await Promise.race([
            new Promise(resolve => {
              image.addEventListener("load",resolve,{once:true});
              image.addEventListener("error",resolve,{once:true});
            }),
            new Promise(resolve => setTimeout(resolve,4000))
          ]);
        }

        mapModuleLoaded = true;
      })();
    }

    try {
      await moduleOpenInFlight.map;
    } finally {
      moduleOpenInFlight.map = null;
    }

    showToolView("map-view","map");
    mapEasterVisitedDistricts = new Set();
    mapEasterSessionActive = true;
    achievementTrack(["map_open"]);
  }

  function fetchApprovedRecipes(options={}) {
    if (approvedRecipesInFlight) {
      return approvedRecipesInFlight;
    }

    if (
      !options.force &&
      distilleryDataLoaded &&
      approvedRecipesRequestState === "ready" &&
      Date.now() - approvedRecipesFetchedAt < 2 * 60 * 1000
    ) {
      return Promise.resolve(true);
    }

    approvedRecipesRequestState = "loading";

    // Jeżeli użytkownik patrzy już na Destylarnię,
    // nie pokazujemy fałszywego "brak badań" podczas requestu.
    if (distilleryDataLoaded) {
      renderAll();
    }

    approvedRecipesInFlight = (async () => {
      const timingStartedAt=requestTimingNow();
      try {
        const payload=await cloudflareApi("/distillery",{
          token:await cloudflareEnsureSession()
        });
        remoteApproved=payload&&payload.recipes&&typeof payload.recipes==="object"
          ? payload.recipes
          : {};
        recipeReservations=payload&&payload.reservations&&typeof payload.reservations==="object"
          ? payload.reservations
          : {};
        recipeRanking=Array.isArray(payload&&payload.ranking) ? payload.ranking : [];
        localStorage.setItem(REMOTE_KEY,JSON.stringify(remoteApproved));
        approvedRecipesRequestState="ready";
        approvedRecipesFetchedAt=Date.now();
        recordRequestTiming("approvedRecipes",requestTimingNow()-timingStartedAt,true,"GET");
        return true;
      } catch(err) {
        approvedRecipesRequestState="error";
        recordRequestTiming("approvedRecipes",requestTimingNow()-timingStartedAt,false,"GET");
        if (err&&err.status===401&&activeToolModule==="distillery") {
          showModuleAccountGate("distillery");
        }
        console.warn("[MenelWars Tools] Destylarnia Cloudflare:",err);
        return false;
      } finally {
        renderAll();
        updateSubmissionInfo();
        experimentalUiRefreshAttention();
        distilleryDataLoaded=true;
      }
    })();

    return approvedRecipesInFlight.finally(()=>{
      approvedRecipesInFlight=null;
    });
  }

  // ============================================================
  // WPŁATY GANGU — LOGOWANIE + CHRONIONE DANE
  // ============================================================

  function formatPaymentsDateTime(value) {
    const text = String(value || "").trim();
    if (!text) return "—";

    const display = /^(\d{2})\.(\d{2})\.(\d{4}),\s*(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
    if (display) {
      return `${display[1]}.${display[2]}.${display[3]} ${display[4]}:${display[5]}${display[6] ? `:${display[6]}` : ""}`;
    }

    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (dateOnly) return `${dateOnly[3]}.${dateOnly[2]}.${dateOnly[1]}`;

    const date = new Date(text);
    return Number.isFinite(date.getTime())
      ? date.toLocaleString("pl-PL",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"})
      : text;
  }

  function formatSaldo(value) {
    return Number(value).toLocaleString("pl-PL",{minimumFractionDigits:0,maximumFractionDigits:2});
  }

  function paymentsRankBadge(index) {
    const position = index + 1;
    if (position === 1) return `<span class="rank-badge gold">1</span>`;
    if (position === 2) return `<span class="rank-badge silver">2</span>`;
    if (position === 3) return `<span class="rank-badge bronze">3</span>`;
    return `<span class="rank-badge normal">${position}</span>`;
  }

  function paymentsRow(player,index=0) {
    const isOwn=normalizedPlayerNick(player.nick)===normalizedPlayerNick(cachedAccountNick());
    const realSaldo=Number(player.saldo)||0,realAiSaldo=Number(player.aiDumpBalance)||0;
    const testState=experimentalUiTestState();
    const testPayment=isOwn&&realSaldo>=0&&Boolean(testState.paymentDebt);
    const testAi=isOwn&&realAiSaldo>=0&&Boolean(testState.aiBlocked);
    const saldo=testPayment?-1:realSaldo,aiSaldo=testAi?-1:realAiSaldo;
    const paymentDeclared=testPayment?Boolean(testState.paymentDebtReportedAt):Boolean(player.paymentDebtDeclared);
    const aiDeclared=testAi?Boolean(testState.aiBlockedReportedAt):Boolean(player.aiDumpDebtDeclared);
    const ownPaymentProblem=isOwn&&(saldo<0||aiSaldo<0||experimentalUiTest("paymentDebt")||experimentalUiTest("aiBlocked"));
    let stateClass = "zero", status = "🟢 Na bieżąco", amount = "0 zł";
    if (saldo < 0) {
      stateClass = "debt";
      status = "🔴 Dług";
      amount = `-${formatSaldo(Math.abs(saldo))} zł`;
    } else if (saldo > 0) {
      stateClass = "credit";
      status = "🔵 Nadpłata";
      amount = `+${formatSaldo(saldo)} zł`;
    }
    return `
      <div class="finance-player-row ${stateClass} ranked-payment-row">
        ${ownPaymentProblem?'<span class="experimental-card-attention experimental-card-attention-critical" aria-label="Dług lub brak możliwości kopania">!</span>':""}
        <div class="payment-rank">${paymentsRankBadge(index)}</div>
        <div class="payment-main">
          <div class="finance-name">${escapeHtml(player.nick)}</div>
          <div class="finance-meta"><span>${status}${testPayment?" · 🧪 test":""}</span></div>
          <div class="finance-meta ai-dump-payment ${aiSaldo < 0 ? "debt" : aiSaldo > 0 ? "credit" : "zero"}">
            <span>♻️ Wysypisko All Inclusive: ${aiSaldo < 0 ? "Dług" : aiSaldo > 0 ? "Nadpłata" : "Saldo 0"}${testAi?" · 🧪 test":""}</span>
            <strong>${aiSaldo > 0 ? "+" : ""}${formatSaldo(aiSaldo)} pkt</strong>
          </div>
          <div class="ai-dump-access ${aiSaldo >= 0 ? "allowed" : "blocked"}">
            ${aiSaldo >= 0 ? "✅ Może kopać" : "⛔ Dług — brak wejścia"}
          </div>
          ${saldo<0 ? paymentDeclared
            ? `<div class="debt-declaration-note">🕒 ${testPayment?"🧪 Test: ":""}Gracz zgłosił uregulowanie wpłaty. Czekamy na nowy stan wpłat.</div>`
            : isOwn ? `<button class="debt-declaration-button" type="button" data-debt-declare="payments" ${testPayment?'data-debt-test="1"':""}>💰 Zgłoś uregulowanie wpłaty</button>` : "" : ""}
          ${aiSaldo<0 ? aiDeclared
            ? `<div class="debt-declaration-note">🕒 ${testAi?"🧪 Test: ":""}Gracz zgłosił uzupełnienie punktów AI. Czekamy na nowy stan Wysypiska AI.</div>`
            : isOwn ? `<button class="debt-declaration-button" type="button" data-debt-declare="ai_dump" ${testAi?'data-debt-test="1"':""}>♻️ Zgłoś uzupełnienie punktów AI</button>` : "" : ""}
        </div>
        <div class="payment-total">${amount}</div>
      </div>
    `;
  }

  function gangToken() {
    return playerAccountSessionToken() || "";
  }

  function makeNonce() {
    if (crypto && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }

    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
  }

  function showPaymentsLogin(message="") {
    const status=el("payments-login-status");
    if (status) status.textContent=message;
    showToolView("gang-gate-view","gang");
    el("gang-tabs").hidden=true;
  }

  function showPaymentsContent() {
    el("gang-tabs").hidden=false;
    showToolView("payments-view","gang");
  }

  function playerAccountSessionToken() {
    return localStorage.getItem(PLAYER_ACCOUNT_SESSION_KEY) || "";
  }

  // ============================================================
  // v20.74 — POMIAR CZASÓW REQUESTÓW
  // ============================================================

  const requestTimingStats = new Map();
  const requestTimingHistory = [];
  const REQUEST_TIMING_HISTORY_MAX = 150;

  function requestTimingNow() {
    return (
      typeof performance !== "undefined" &&
      typeof performance.now === "function"
    )
      ? performance.now()
      : Date.now();
  }

  function recordRequestTiming(
    action,
    durationMs,
    ok=true,
    method="GET"
  ) {
    const key =
      `${String(method || "GET").toUpperCase()} ${String(action || "unknown")}`;

    const ms =
      Math.max(
        0,
        Math.round(Number(durationMs) || 0)
      );

    const item =
      requestTimingStats.get(key) || {
        action:key,
        count:0,
        success:0,
        errors:0,
        totalMs:0,
        minMs:null,
        maxMs:0,
        lastMs:0,
        lastAt:""
      };

    item.count++;
    item.success += ok ? 1 : 0;
    item.errors += ok ? 0 : 1;
    item.totalMs += ms;
    item.minMs =
      item.minMs === null
        ? ms
        : Math.min(item.minMs,ms);
    item.maxMs =
      Math.max(item.maxMs,ms);
    item.lastMs = ms;
    item.lastAt =
      new Date().toISOString();

    requestTimingStats.set(
      key,
      item
    );

    requestTimingHistory.push({
      action:key,
      ms,
      ok:Boolean(ok),
      at:item.lastAt
    });

    if (
      requestTimingHistory.length >
      REQUEST_TIMING_HISTORY_MAX
    ) {
      requestTimingHistory.splice(
        0,
        requestTimingHistory.length -
        REQUEST_TIMING_HISTORY_MAX
      );
    }
  }

  function requestTimingSummary() {
    return Array.from(
      requestTimingStats.values()
    )
      .map(item => ({
        request:item.action,
        count:item.count,
        avgMs:
          item.count
            ? Math.round(item.totalMs / item.count)
            : 0,
        minMs:item.minMs ?? 0,
        maxMs:item.maxMs,
        lastMs:item.lastMs,
        errors:item.errors,
        lastAt:item.lastAt
      }))
      .sort(
        (a,b) =>
          b.avgMs - a.avgMs
      );
  }

  window.mwRequestTimings = () => {
    const summary =
      requestTimingSummary();

    console.table(summary);

    return {
      summary,
      history:
        requestTimingHistory.slice()
    };
  };

  window.mwClearRequestTimings = () => {
    requestTimingStats.clear();
    requestTimingHistory.length = 0;

    console.info(
      "[MenelWars Tools] Wyczyszczono pomiary requestów."
    );
  };



  function cloudflareSessionToken() {
    return localStorage.getItem(CLOUDFLARE_SESSION_KEY) || "";
  }

  function setCloudflareSessionToken(token) {
    const clean=String(token||"");
    if (clean) localStorage.setItem(CLOUDFLARE_SESSION_KEY,clean);
    else localStorage.removeItem(CLOUDFLARE_SESSION_KEY);
  }

  async function cloudflareApi(path,options={}) {
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    try {
      const response=await fetch(`${CLOUDFLARE_API_URL}${path}`,{
        method:options.method||"GET",
        headers:{
          Accept:"application/json",
          ...(options.token ? {Authorization:`Bearer ${options.token}`} : {}),
          ...(options.body ? {"Content-Type":"application/json"} : {})
        },
        body:options.body ? JSON.stringify(options.body) : undefined,
        signal:controller.signal
      });
      const payload=await response.json().catch(()=>null);
      if (!response.ok || !payload || payload.ok===false) {
        const error=new Error(payload&&payload.error ? payload.error : `Nowy serwer zwrócił błąd ${response.status}.`);
        error.status=response.status;
        error.payload=payload;
        error.data=payload;
        throw error;
      }
      return payload;
    } finally {
      clearTimeout(timeout);
    }
  }

  let cloudflareSessionInFlight=null;

  async function cloudflareEnsureSession() {
    if (cloudflareSessionInFlight) return cloudflareSessionInFlight;
    const request=(async()=>{
      let token=cloudflareSessionToken();
      if (token) {
        try {
          await cloudflareApi("/auth/session",{token});
          return token;
        } catch (err) {
          if (err&&err.status!==401) throw err;
          setCloudflareSessionToken("");
          token="";
        }
      }
      const legacySessionToken=playerAccountSessionToken();
      if (!legacySessionToken) throw new Error("Zaloguj się najpierw do Konta.");
      const result=await cloudflareApi("/auth/legacy-exchange",{
        method:"POST",
        body:{legacySessionToken}
      });
      token=String(result&&result.session&&result.session.token||"");
      if (!token) throw new Error("Nowy serwer nie utworzył sesji.");
      setCloudflareSessionToken(token);
      return token;
    })();
    cloudflareSessionInFlight=request;
    try { return await request; }
    finally { if (cloudflareSessionInFlight===request) cloudflareSessionInFlight=null; }
  }

  function achievementComparisonEntries(unlocked={}) {
    const result=[];
    const knownIds=new Set(
      [...ACHIEVEMENT_CATEGORIES,EASTER_EGG_CATEGORY]
        .flatMap(category=>category.items.map(item=>item[0]))
    );
    Object.entries(unlocked||{}).forEach(([id,value])=>{
      if (knownIds.has(id) && Number.isFinite(Number(value)) && Number(value)>0) {
        result.push([id,Number(value)]);
      }
    });
    const aiWins=unlocked && unlocked.pvpAiWins && typeof unlocked.pvpAiWins==="object"
      ? unlocked.pvpAiWins : {};
    Object.entries(aiWins).forEach(([presetId,value])=>{
      if (
        /^preset-(30|35|40|45|50|55|60|65|70)-(offense|bruiser|skirmish)$/.test(presetId) &&
        Number.isFinite(Number(value)) && Number(value)>0
      ) result.push([`pvpAiWins.${presetId}`,Number(value)]);
    });
    return result.sort((left,right)=>left[0].localeCompare(right[0]));
  }

  let cloudflareAchievementCache=null;
  let cloudflareAchievementCacheAt=0;
  let cloudflareAchievementCacheToken="";
  let cloudflareAchievementSyncInFlight=null;

  async function cloudflareAchievementsForAccount(account,options={}) {
    if (!account) return {};
    const legacySessionToken=playerAccountSessionToken();
    const sessionEpoch=playerAccountSessionEpoch;
    const cacheFresh=
      cloudflareAchievementCache &&
      cloudflareAchievementCacheToken===legacySessionToken &&
      Date.now()-cloudflareAchievementCacheAt<5*60*1000;
    if (!options.force && cacheFresh) {
      account.achievements=cloudflareAchievementCache;
      return cloudflareAchievementCache;
    }
    if (cloudflareAchievementSyncInFlight) return cloudflareAchievementSyncInFlight;
    const request=(async()=>{
      const token=await cloudflareEnsureSession();
      const result=await cloudflareApi("/achievements",{token});
      if (!playerAccountSessionIsCurrent(legacySessionToken,sessionEpoch)) return {};
      const unlocked=result&&(result.achievements||result.unlocked)||{};
      cloudflareAchievementCache=unlocked;
      cloudflareAchievementCacheAt=Date.now();
      cloudflareAchievementCacheToken=legacySessionToken;
      account.achievements=unlocked;
      if (cachedAccountStatus && cachedAccountStatusToken===legacySessionToken) {
        cachedAccountStatus.achievements=unlocked;
      }
      return unlocked;
    })();
    cloudflareAchievementSyncInFlight=request;
    try { return await request; }
    finally {
      if (cloudflareAchievementSyncInFlight===request) cloudflareAchievementSyncInFlight=null;
    }
  }

  // Każda odpowiedź asynchroniczna pamięta numer sesji, dla której została
  // uruchomiona. Po wylogowaniu lub zalogowaniu na inne konto spóźniona
  // odpowiedź nie może już zmienić ekranu ani wyczyścić nowej sesji.
  let playerAccountSessionEpoch = 0;

  function playerAccountSessionIsCurrent(token,epoch) {
    return (
      playerAccountSessionEpoch === epoch &&
      playerAccountSessionToken() === String(token || "")
    );
  }

  function setPlayerAccountSessionToken(token) {
    const previousToken = playerAccountSessionToken();
    const nextToken = String(token || "");
    if(previousToken!==nextToken){window.MarketView?.clear();window.BattleAnalyzer?.reset();}

    if (token) {
      localStorage.setItem(
        PLAYER_ACCOUNT_SESSION_KEY,
        nextToken
      );
    } else {
      localStorage.removeItem(
        PLAYER_ACCOUNT_SESSION_KEY
      );
    }

    if (previousToken !== nextToken) {
      playerAccountSessionEpoch++;
      const cloudToken=cloudflareSessionToken();
      if (cloudToken) cloudflareApi("/auth/logout",{method:"POST",token:cloudToken}).catch(()=>{});
      setCloudflareSessionToken("");
    }

    cachedAccountStatus = null;
    cachedAccountStatusAt = 0;
    cachedAccountStatusToken = "";
    accountStatusInFlight = null;
    cloudflareAchievementCache = null;
    cloudflareAchievementCacheAt = 0;
    cloudflareAchievementCacheToken = "";
    cloudflareAchievementSyncInFlight = null;

    // Uprawnienia do moderacji zapotrzebowania są przypisane do konkretnego
    // konta. Po zmianie sesji nie wolno zachować roli poprzedniego użytkownika.
    if (typeof gangDemandAdminGlobal !== "undefined") {
      gangDemandAdminGlobal = false;
      gangDemandCacheGlobal = null;
      gangDemandBlockedIdsGlobal = new Set();
      gangDemandLoadInFlightGlobal = null;
    }

    // Te dane zawierają elementy zależne od zalogowanego gracza. Bez ich
    // wyczyszczenia po zmianie konta przez kilka minut mogły być widoczne
    // prywatne buildy, pensja lub uprawnienia poprzedniej osoby.
    if (typeof latestGangPayload !== "undefined") {
      latestGangPayload = null;
      latestGangPayloadAt = 0;
      paymentsLoadInFlight = null;
    }
    if (typeof buildListsLoaded !== "undefined") {
      buildListsLoaded = false;
      buildListsFetchedAt = 0;
      buildPublicItems = [];
      buildMyItems = [];
      buildPrivatePreviewItems = [];
      buildListsFetchInFlight = null;
    }
    if (typeof gangPollsCache !== "undefined") {
      gangPollsCache = null;
      gangPollsCacheAt = 0;
      gangPollsCacheToken = "";
      gangPollsLoadInFlight = null;
    }
    if (typeof gangMenuStatusCache !== "undefined") {
      gangMenuStatusCache = null;
      gangMenuStatusCacheAt = 0;
      gangMenuStatusCacheToken = "";
      gangMenuStatusInFlight = null;
    }
    if (typeof accountAdminPlayersCache !== "undefined") {
      accountAdminPlayersCache = null;
      accountAdminPlayersCacheAt = 0;
      accountAdminPlayersCacheToken = "";
      accountAdminPlayersInFlight = null;
    }
    if (typeof adminSubmissionsCache !== "undefined") {
      invalidateAdminSubmissionsCache();
      adminSubmissionsInFlight = null;
      adminPendingSubmissionRows.clear();
    }
    if (typeof adminDashboardStatusInFlight !== "undefined") {
      adminDashboardStatusInFlight = null;
    }
    if (typeof adminSectionLoadedAt !== "undefined") {
      adminSectionLoadedAt.clear();
    }
    if (typeof adminWarmLoadedAt !== "undefined") {
      adminWarmLoadedAt = 0;
    }
    experimentalUiApply(null);
  }

  async function playerAccountPostAction(action,data={}) {
    const routes={
      playerAccountLogin:["/auth/login",{nick:data.nick,password:data.password},false],
      playerAccountActivate:["/auth/activate",{nick:data.nick,code:data.code,newPassword:data.newPassword},false],
      playerAccountResetWithCode:["/auth/reset",{nick:data.nick,code:data.code,newPassword:data.newPassword},false],
      playerAccountChangePassword:["/auth/change-password",{currentPassword:data.currentPassword,newPassword:data.newPassword},true],
      playerAccountLogoutOtherSessions:["/auth/logout-others",{},true],
      playerAccountLogout:["/auth/logout",{},true]
    };
    const route=routes[action];
    if (!route) throw new Error("Nieznana operacja Konta.");
    const token=route[2] ? (cloudflareSessionToken()||playerAccountSessionToken()) : "";
    const result=await cloudflareApi(route[0],{method:"POST",token,body:route[1]});
    if (result&&result.session&&result.session.token) {
      setPlayerAccountSessionToken(result.session.token);
      setCloudflareSessionToken(result.session.token);
    }
    return result;
  }

  let cachedAccountStatus = null;
  let cachedAccountStatusAt = 0;
  let cachedAccountStatusToken = "";
  let accountStatusInFlight = null;

  async function playerAccountStatus(options={}) {
    const token=playerAccountSessionToken();
    if (!token) {
      cachedAccountStatus=null;
      cachedAccountStatusAt=0;
      cachedAccountStatusToken="";
      experimentalUiApply(null);
      syncFinanceAdminToolsVisibility(null);
      return null;
    }

    const strict=Boolean(options.strict);
    try {
      const cloudToken=cloudflareSessionToken()||await cloudflareEnsureSession();
      const result=await cloudflareApi("/auth/account",{token:cloudToken});
      if (cloudToken!==token) {
        localStorage.setItem(PLAYER_ACCOUNT_SESSION_KEY,cloudToken);
        playerAccountSessionEpoch++;
      }
      cachedAccountStatus=result;
      cachedAccountStatusAt=Date.now();
      cachedAccountStatusToken=cloudToken;
      setCloudflareSessionToken(cloudToken);
      updateHomeAccountState(result);
      experimentalUiApply(result);
      syncFinanceAdminToolsVisibility(result);
      return result;
    } catch(err) {
      if (err&&err.status===401) setPlayerAccountSessionToken("");
      if (strict) throw err;
      return null;
    }
  }

  let accountViewRenderInFlight = null;

  const ACHIEVEMENT_CATEGORIES = [
    {id:"distillery",icon:"🥃",medal:"assets/achievements/distillery-medal.png",title:"Destylarnia",items:[
      ["distillery_reserve","Rezerwacja stolika","Zarezerwuj recepturę."],["distillery_result","Wynik spod lady","Wyślij poprawny wynik receptury."],["distillery_accepted","Receptura uznana","Twój wynik zostanie zaakceptowany."],["distillery_import","Księgowy z Excela","Użyj importu wyników z gry."]
    ]},
    {id:"garden",icon:"🌱",medal:"assets/achievements/garden-medal.png",title:"Ogród",items:[
      ["garden_plant_onion","Pierwsza cebulka","Posadź cebulę."],["garden_plant_potato","Ziemniak na próbę","Posadź młode ziemniaki."],["garden_harvest_onion","Cebulowy plon","Zbierz cebulę po co najmniej 40 h."],["garden_harvest_potato","Kartoflany plon","Zbierz ziemniaki po co najmniej 40 h."],["garden_check","Czujne oko","Odpowiedz Tak albo Nie na pytanie o etap."],["garden_checks_three","Dziennik ogrodnika","Zostaw trzy odpowiedzi Tak/Nie w jednej uprawie."]
    ]},
    {id:"pvp",icon:"⚔️",medal:"assets/achievements/pvp-medal.png",title:"PvP",items:[
      ["pvp_build","Gotów do ustawki","Zapisz pierwszy kompletny build."],["pvp_simulation","Próba generalna","Uruchom pierwszą symulację."],["pvp_ai_first","Bolek poszedł spać","W 1 000 walk osiągnij minimum 80% wygranych z pierwszym AI."],["pvp_ai_district","Dzielnica oczyszczona","Osiągnij minimum 80% wygranych z kompletem trzech AI na jednym poziomie."],["pvp_ai_50","Poziom wyżej","Osiągnij minimum 80% wygranych z AI lvl 50."],["pvp_ai_60","Stary wyjadacz","Osiągnij minimum 80% wygranych z AI lvl 60."],["pvp_ai_all","Król melin","Osiągnij minimum 80% wygranych z wszystkimi 27 AI."],["pvp_underdog","Dawid kontra Goliat","Osiągnij minimum 80% wygranych z AI co najmniej 5 poziomów wyżej."],["pvp_hp_2000","Dwa tysiące powodów","Zapisz build z minimum 2 000 HP."],["pvp_attack_1000","Tysiąc argumentów","Zapisz build z minimum 1 000 ATK."],["pvp_defense_1000","Mur z meliny","Zapisz build z minimum 1 000 DEF."],["pvp_public_build","Pokaż, co masz","Udostępnij publiczny build."],["pvp_stat_50","Specjalizacja","Rozdaj 50 punktów w jednym atrybucie."],["pvp_tree_single","Jedna droga","Przy 50 punktach wybierz wszystkie perki A albo wszystkie B."],["pvp_level_50","Weteran ustawki","Zapisz build na poziomie co najmniej 50."],["pvp_public_fight","Ustawka z ulicy","Symuluj walkę z publicznym buildem innej osoby."],["pvp_public_win","Wygrana na dzielni","W 1 000 walk osiągnij 80% wygranych z publicznym buildem innej osoby."]
    ]},
    {id:"map",icon:"🗺️",medal:"assets/achievements/map-medal.png",title:"Mapa",items:[["map_open","Znam teren","Sprawdź mapę."]]},
    {id:"gang",icon:"🏢",medal:"assets/achievements/gang-medal.png",title:"Gang",items:[
      ["league_podium","Filar drużyny","Zajmij miejsce 1–3 (także ex aequo) w swoim gangu według dodatniego bilansu XP w zakończonym meczu Ligi. Wymaga kompletnego raportu zaimportowanego po rozliczeniu o 22:35."],
      ["gang_overpay_10k","Nadpłata 10k","Osiągnij 10 000 nadpłaty."],["gang_overpay_50k","Nadpłata 50k","Osiągnij 50 000 nadpłaty."],["gang_overpay_100k","Nadpłata 100k","Osiągnij 100 000 nadpłaty."],["gang_overpay_250k","Nadpłata 250k","Osiągnij 250 000 nadpłaty."],["gang_overpay_500k","Nadpłata 500k","Osiągnij 500 000 nadpłaty."],["gang_overpay_1m","Nadpłata 1 mln","Osiągnij 1 000 000 nadpłaty."],["gang_top3","Podium wpłat","Znajdź się w TOP 3 wpłat."],["gang_employed","Etat w melinie","Bądź zatrudniony w Spółce."],["gang_salary_10k","Pensja 10k","Osiągnij należną pensję 10 000 zł."],["gang_salary_50k","Pensja 50k","Osiągnij należną pensję 50 000 zł."],["gang_salary_100k","Pensja 100k","Osiągnij należną pensję 100 000 zł."],["gang_salary_fund","Pensja dla ekipy","Przekaż wypłatę do Funduszu."],["gang_fund_10k","Fundusz 10k","Przekaż 10 000 pensji do Funduszu."],["gang_fund_50k","Fundusz 50k","Przekaż 50 000 pensji do Funduszu."],["gang_fund_100k","Fundusz 100k","Przekaż 100 000 pensji do Funduszu."],["gang_fund_250k","Fundusz 250k","Przekaż 250 000 pensji do Funduszu."],["gang_fund_500k","Fundusz 500k","Przekaż 500 000 pensji do Funduszu."],["gang_fund_1m","Fundusz 1 mln","Przekaż 1 000 000 pensji do Funduszu."],["gang_login","Swój wśród swoich","Zaloguj się do strefy Gangu."],["gang_vote","Głos ulicy","Oddaj głos w ankiecie."],["gang_goal","Plan ekipy","Sprawdź cele Gangu."],["gang_announcements","Wieści z meliny","Przeczytaj ogłoszenia."],["gang_demand","Lista zakupów","Dodaj pierwsze zapotrzebowanie ekipy."]
    ]}
  ];

  const EASTER_EGG_CATEGORY = {
    id:"easter-eggs",icon:"🥚",medal:"assets/achievements/easter-egg-medal.png",title:"Easter eggi",items:[
      ["easter_bolek_mirror","Bolek w lustrze","Zapisz build nazwany Bolek Bimberek i uruchom nim 1 000 walk przeciw Bolekowi Bimberkowi."],
      ["easter_indecisive_president","Niezdecydowany prezes","Po wejściu do Gangu przejdź trzy razy: Spółka → Wpłaty."],
      ["easter_all_districts","Mieszkaniec wszystkich dzielnic","W jednej otwartej sesji Mapy wskaż „Jestem tutaj” w każdej dzielnicy."],
      ["easter_forgetful_watering","Zapominalski podlewacz","W ciągu 30 sekund ustaw suwak podlewania kolejno: 1%, 100%, 1%, 100%. Wartości pomiędzy nie przeszkadzają."]
    ]
  };

  function achievementCategoriesFor(unlocked={}) {
    const eggUnlocked = EASTER_EGG_CATEGORY.items.some(item=>Boolean(unlocked && unlocked[item[0]]));
    return eggUnlocked ? [...ACHIEVEMENT_CATEGORIES,EASTER_EGG_CATEGORY] : ACHIEVEMENT_CATEGORIES;
  }

  function achievementsHtml(unlocked={},expandedCategories=new Set()) {
    const categories=achievementCategoriesFor(unlocked);
    const total=categories.reduce((sum,category)=>sum+category.items.length,0);
    const count=Object.keys(unlocked || {}).filter(id=>categories.some(category=>category.items.some(item=>item[0]===id))).length;
    const percent=total ? Math.round(count/total*100) : 0;
    return `<section class="achievements-card"><div class="achievements-head"><div><strong>🏆 Osiągnięcia</strong><small>${count} odblokowane · ${total-count} pozostałe · ${total} łącznie</small></div><b>${percent}%</b></div><div class="achievements-progress"><i style="width:${percent}%"></i></div>${categories.map(category=>{const complete=category.items.filter(item=>unlocked && unlocked[item[0]]).length;const secretCategory=category.id==="easter-eggs";return `<details class="achievement-category" data-achievement-category="${category.id}"${expandedCategories.has(category.id)?" open":""}><summary><span>${category.icon} ${category.title}</span><small>${complete} / ${category.items.length}</small></summary><div class="achievement-grid">${category.items.map(([id,title,description])=>{const done=Boolean(unlocked && unlocked[id]);const visibleTitle=!secretCategory || done ? title : "???";const visibleDescription=!secretCategory || done ? description : "???";return `<span class="achievement-badge ${done?"done":"locked"}" tabindex="0" title="${escapeHtml(visibleDescription)}"><b><img src="${category.medal}" alt="" aria-hidden="true"></b><span>${escapeHtml(visibleTitle)}</span><small>${escapeHtml(visibleDescription)}</small></span>`;}).join("")}</div></details>`;}).join("")}</section>`;
  }

  function achievementCategoryMedals(unlocked={}) {
    return achievementCategoriesFor(unlocked).map(category=>{
      const complete=category.items.filter(item=>unlocked && unlocked[item[0]]).length;
      const percent=category.items.length ? complete/category.items.length*100 : 0;
      const tier=percent===100 ? "platinum" : percent>=75 ? "gold" : percent>=50 ? "silver" : percent>=25 ? "bronze" : "";
      return Object.assign({},category,{complete,percent,tier});
    }).filter(category=>category.tier);
  }

  function achievementOverallMedal(unlocked={}) {
    const categories=achievementCategoriesFor(unlocked);
    const total=categories.reduce((sum,category)=>sum+category.items.length,0);
    const complete=Object.keys(unlocked || {}).filter(id=>categories.some(category=>category.items.some(item=>item[0]===id))).length;
    const percent=total ? complete/total*100 : 0;
    const tier=percent>=100 ? "platinum" : percent>=75 ? "gold" : percent>=50 ? "silver" : percent>=25 ? "bronze" : "";
    return tier ? {tier,complete,total,percent,medal:`assets/achievements/overall-${tier}.png`} : null;
  }

  function adminPanelIsOpen() {
    const panel = el("admin-view");
    return Boolean(panel && !panel.hidden && panel.isConnected);
  }

  async function renderAccountView(options={}) {
    const forceRefresh =
      Boolean(options.force);

    // Panel Admina jest osadzony wewnątrz widoku Konta. Ponowne zbudowanie
    // account-content usuwałoby go z DOM razem z otwartymi sekcjami i polami,
    // przez co tekst kopiowany przez administratora znikał przy focus/return.
    // Dane panelu odświeżają się wyłącznie ręcznym przyciskiem Admina.
    if (adminPanelIsOpen() && playerAccountSessionToken()) return cachedAccountStatus;

    const box = el("account-content");
    const status = el("account-status");
    const adminHost = el("account-admin-host");
    if (!box) return;

    // Odświeżenie statusu po focusie nie może zwijać kategorii, które
    // użytkownik właśnie przeglądał.
    const expandedAchievementCategories=new Set(
      Array.from(box.querySelectorAll(".achievement-category[open]"))
        .map(item=>String(item.dataset.achievementCategory||""))
        .filter(Boolean)
    );

    // Jeśli status nie jest jeszcze w cache, pokaż od razu jasny stan ładowania
    // zamiast pozostawiać użytkownika z wrażeniem zawieszenia.
    if (
      playerAccountSessionToken() &&
      !cachedAccountStatus
    ) {
      box.innerHTML = `
        <div class="account-card">
          <div class="loading-inline">
            <span class="loading-spinner" aria-hidden="true"></span>
            Ładowanie konta...
          </div>
        </div>
      `;
    }

    if (adminHost) {
      const adminPanel = el("admin-view");
      if (adminPanel && adminPanel.parentElement === adminHost) {
        adminPanel.hidden = true;
      }
    }

    const account =
      await playerAccountStatus({
        force:forceRefresh
      });

    window.LeagueSyncPanel?.configure(async(path,options={})=>cloudflareApi(path,{...options,token:await cloudflareEnsureSession()}),account);

    if (!account) {
      box.innerHTML = `
        <div class="account-card">
          <b>🔐 Logowanie</b>
          <div class="account-form" style="margin-top:9px">
            <label><span>Nick z gry</span><input id="account-login-nick" maxlength="40" placeholder="np. RoQ"></label>
            <label><span>Hasło lub kod 24h przy pierwszym logowaniu</span><input id="account-login-password" type="password" maxlength="128" placeholder="Hasło / kod"></label>
            <button id="account-login-button" class="primary-btn" type="button">🔐 Zaloguj</button>
          </div>
          <div class="account-note">Pierwsze logowanie: wpisz swój nick i kod 24h od administratora. Następnie ustawisz własne hasło.</div>
        </div>

        <div id="account-setup" class="account-card" style="margin-top:10px" hidden>
          <b>🔑 Ustaw własne hasło</b>
          <div class="account-form" style="margin-top:8px">
            <input id="account-new-password" type="password" placeholder="Nowe hasło — minimum 8 znaków">
            <input id="account-new-password-2" type="password" placeholder="Powtórz hasło">
            <button id="account-activate-button" class="primary-btn" type="button">✅ Aktywuj konto</button>
          </div>
        </div>

        <div class="account-card" style="margin-top:10px">
          <button id="account-reset-open" type="button">🔑 Mam kod resetujący hasło</button>
          <div id="account-reset-panel" class="account-form" style="margin-top:8px" hidden>
            <input id="account-reset-nick" placeholder="Nick z gry">
            <input id="account-reset-code" type="password" placeholder="Kod 24h">
            <input id="account-reset-password" type="password" placeholder="Nowe hasło">
            <input id="account-reset-password-2" type="password" placeholder="Powtórz nowe hasło">
            <button id="account-reset-button" class="primary-btn" type="button">✅ Ustaw nowe hasło</button>
          </div>
        </div>
      `;

      let pendingNick = "";
      let pendingCode = "";

      el("account-login-button")?.addEventListener("click",async event => {
        const button = event.currentTarget;
        const nick = el("account-login-nick").value.trim();
        const password = el("account-login-password").value;
        if (!nick || !password) { status.textContent="Podaj nick i hasło."; return; }

        setActionLoading(button,status,"Logowanie...");
        try {
          const result = await playerAccountPostAction("playerAccountLogin",{nick,password});
          setPlayerAccountSessionToken(result.session.token);
          status.textContent="✅ Zalogowano.";
          await renderAccountView();
          await window.ToolNavigation?.resume();
        } catch (err) {
          if (err.data && err.data.needsActivation) {
            pendingNick=nick;
            pendingCode=password;
            el("account-setup").hidden=false;
            status.textContent="Ustaw własne hasło do konta.";
          } else status.textContent=err.message || "Nie udało się zalogować.";
        } finally { clearActionLoading(button); }
      });

      el("account-activate-button")?.addEventListener("click",async event => {
        const button=event.currentTarget;
        const p1=el("account-new-password").value;
        const p2=el("account-new-password-2").value;
        if (!pendingNick || !pendingCode) { status.textContent="Najpierw wpisz nick i kod 24h."; return; }
        if (p1!==p2) { status.textContent="Hasła nie są identyczne."; return; }
        if (p1.length<8) { status.textContent="Hasło musi mieć minimum 8 znaków."; return; }
        setActionLoading(button,status,"Aktywowanie konta...");
        try {
          const result=await playerAccountPostAction("playerAccountActivate",{nick:pendingNick,code:pendingCode,newPassword:p1});
          setPlayerAccountSessionToken(result.session.token);
          status.textContent="✅ Konto zostało aktywowane.";
          await renderAccountView();
          await window.ToolNavigation?.resume();
        } catch(err) { status.textContent=err.message || "Nie udało się aktywować konta."; }
        finally { clearActionLoading(button); }
      });

      el("account-reset-open")?.addEventListener("click",()=>{
        el("account-reset-panel").hidden=!el("account-reset-panel").hidden;
      });

      el("account-reset-button")?.addEventListener("click",async event => {
        const button=event.currentTarget;
        const nick=el("account-reset-nick").value.trim();
        const code=el("account-reset-code").value.trim();
        const p1=el("account-reset-password").value;
        const p2=el("account-reset-password-2").value;
        if (!nick || !code) { status.textContent="Podaj nick i kod 24h."; return; }
        if (p1!==p2) { status.textContent="Hasła nie są identyczne."; return; }
        if (p1.length<8) { status.textContent="Hasło musi mieć minimum 8 znaków."; return; }
        setActionLoading(button,status,"Resetowanie hasła...");
        try {
          const result=await playerAccountPostAction("playerAccountResetWithCode",{nick,code,newPassword:p1});
          setPlayerAccountSessionToken(result.session.token);
          status.textContent="✅ Hasło zostało zmienione i zalogowano.";
          await renderAccountView();
          await window.ToolNavigation?.resume();
        } catch(err) { status.textContent=err.message || "Nie udało się zresetować hasła."; }
        finally { clearActionLoading(button); }
      });

      return;
    }

    let achievementSyncError=null;
    try {
      await cloudflareAchievementsForAccount(account,{force:forceRefresh});
    } catch(err) {
      achievementSyncError=err;
    }

    // Konto staje się źródłem tożsamości dla obecnych funkcji.

    const profileMedals=achievementCategoryMedals(account.achievements || {});
    const overallMedal=achievementOverallMedal(account.achievements || {});

    box.innerHTML = `
      <div class="account-card logged">
        <div class="account-profile-heading"><b>👤 ${escapeHtml(account.nick)}</b>${overallMedal?`<span class="account-overall-medal ${overallMedal.tier}" title="Postęp ogólny: ${overallMedal.complete} / ${overallMedal.total} (${Math.round(overallMedal.percent)}%)"><img src="${overallMedal.medal}" alt="Medal ogólnego postępu"></span>`:""}</div>
        ${profileMedals.length?`<div class="account-achievement-medals" aria-label="Medale kategorii">${profileMedals.map(category=>`<span class="account-achievement-medal ${category.tier}" title="${escapeHtml(category.title)}: ${category.complete} / ${category.items.length} (${Math.round(category.percent)}%)"><img src="${category.medal}" alt="${escapeHtml(category.title)}"></span>`).join("")}</div>`:""}
        <div style="margin-top:5px">✅ Sesja aktywna${account.admin ? (Number(account.adminTier)>=2 ? " · 🛠 Administrator T2" : " · 🛠 Administracja") : account.officer ? " · 🎖 Ranga oficerska" : ""}</div>
        <div style="margin-top:7px"><span class="account-session-stat">📱 Aktywne sesje: ${Number(account.sessionCount)||0}</span></div>
        <div class="account-actions">
          <button id="account-change-open" type="button">🔑 Zmień hasło</button>
          <button id="account-logout-others" type="button">📱 Wyloguj inne sesje</button>
          <button id="account-logout" class="logout-btn" type="button">🚪 Wyloguj</button>
        </div>

        ${account.admin ? `<div class="account-admin-link"><button id="account-admin-open" class="primary-btn" type="button">🛠 Panel administratora</button></div>` : ""}
      </div>

      ${account.admin&&Number(account.adminTier)>=2&&String(account.nick).toLocaleLowerCase('pl')==='roq'?'<div id="private-drink-reminder" class="account-card"></div><div id="private-garden-reminder" class="account-card"></div><div id="private-investment-reminder" class="account-card"></div><div id="private-raid-cooldowns" class="account-card"></div>':''}
      ${accountAppearanceHtml(account)}

      <div class="account-card notification-settings">
        <b>🔔 Powiadomienia</b>
        <label style="margin-top:9px"><input id="account-notifications-enabled" type="checkbox" checked> Chcę otrzymywać powiadomienia</label>
        <button id="account-notifications-device" type="button" style="margin-top:9px">🔔 Aktywuj na tym urządzeniu</button>
        <div id="account-notifications-note" class="account-note">Ogłoszenia, Zapotrzebowanie, Ogród, Destylarnia i alerty obserwowanych przedmiotów z Giełdy. Telefon poprosi jednorazowo o zgodę systemową.</div>
      </div>

      <div id="account-change-panel" class="account-card" style="margin-top:10px" hidden>
        <b>🔑 Zmiana hasła</b>
        <div class="account-form" style="margin-top:8px">
          <input id="account-current-password" type="password" placeholder="Aktualne hasło">
          <input id="account-change-password" type="password" placeholder="Nowe hasło">
          <input id="account-change-password-2" type="password" placeholder="Powtórz nowe hasło">
          <button id="account-change-save" class="primary-btn" type="button">✅ Zapisz nowe hasło</button>
        </div>
      </div>
      ${achievementsHtml(account.achievements || {},expandedAchievementCategories)}
    `;

    if(el('private-garden-reminder'))void window.GardenReminder?.mount(el('private-garden-reminder'),async(path,options={})=>cloudflareApi(path,{...options,token:await cloudflareEnsureSession()}));
    if(el('private-drink-reminder'))void window.DrinkReminder?.mount(el('private-drink-reminder'),async(path,options={})=>cloudflareApi(path,{...options,token:await cloudflareEnsureSession()}));
    if(el('private-investment-reminder'))void window.InvestmentReminder?.mount(el('private-investment-reminder'),async(path,options={})=>cloudflareApi(path,{...options,token:await cloudflareEnsureSession()}));
    if(el('private-raid-cooldowns'))void window.RaidCooldowns?.mount(el('private-raid-cooldowns'),async(path,options={})=>cloudflareApi(path,{...options,token:await cloudflareEnsureSession()}));
    configureAccountAppearance(account);
    void configureNotificationControls();
    void checkImportantAnnouncement();

    if (achievementSyncError) {
      status.textContent=`⚠️ Nie udało się odświeżyć osiągnięć z Cloudflare: ${achievementSyncError.message||"błąd połączenia"}. Pokazuję ostatnie dostępne dane.`;
    }

    if (account.admin) {
      // Badge panelu Admina ma być aktualny już na ekranie Konta,
      // bez konieczności otwierania samego panelu.
      loadAdminDashboardStatus()
        .catch(()=>{});
    }

    el("account-change-open")?.addEventListener("click",()=>{
      el("account-change-panel").hidden=!el("account-change-panel").hidden;
    });

    el("account-change-save")?.addEventListener("click",async event => {
      const button=event.currentTarget;
      const currentPassword=el("account-current-password").value;
      const p1=el("account-change-password").value;
      const p2=el("account-change-password-2").value;
      if (p1!==p2) { status.textContent="Nowe hasła nie są identyczne."; return; }
      setActionLoading(button,status,"Zmiana hasła...");
      try {
        const result=await playerAccountPostAction("playerAccountChangePassword",{sessionToken:playerAccountSessionToken(),currentPassword,newPassword:p1});
        setPlayerAccountSessionToken(result.session.token);
        status.textContent="✅ Hasło zostało zmienione.";
        await renderAccountView();
      } catch(err) { status.textContent=err.message || "Nie udało się zmienić hasła."; }
      finally { clearActionLoading(button); }
    });

    el("account-logout-others")
      ?.addEventListener(
        "click",
        async event => {
          const button = event.currentTarget;

          if (
            !window.confirm(
              "Wylogować wszystkie pozostałe sesje tego konta?"
            )
          ) return;

          setActionLoading(
            button,
            status,
            "Wylogowywanie innych sesji..."
          );

          criticalOperationStart(
            "🚫 Wylogowuję inne sesje…",
            "Unieważniam pozostałe sesje i czekam na potwierdzenie serwera."
          );

          try {
            adminLoaderTexts(
              "sessions"
            );

            await playerAccountPostAction(
              "playerAccountLogoutOtherSessions",
              {sessionToken:playerAccountSessionToken()}
            );

            status.textContent =
              "✅ Pozostałe sesje zostały wylogowane.";

            await renderAccountView();

          } catch (err) {
            status.textContent =
              err.message ||
              "Nie udało się wylogować innych sesji.";
          } finally {
            criticalOperationFinish();
            clearActionLoading(button);
          }
        }
      );


    el("account-logout")?.addEventListener("click",async ()=>{
      try { await playerAccountPostAction("playerAccountLogout",{sessionToken:playerAccountSessionToken()}); } catch(err) {}
      setPlayerAccountSessionToken("");
      await renderAccountView();
    });

    const openAccountAdminPanel=(scrollToPanel=false)=>{
      const host=el("account-admin-host");
      const panel=el("admin-view");

      if (host && panel) {
        host.appendChild(panel);
        panel.hidden=false;
        el("admin-login").hidden=true;
        el("admin-content").hidden=false;
        // Po przeniesieniu panelu do Konta odśwież widoczność narzędzi T2.
        // Nie opieraj jej na wcześniejszym stanie DOM ani starym cache sesji.
        experimentalUiApply(account);
        playerAccountStatus().then(fresh=>{
          if(fresh){experimentalUiApply(fresh);window.LeagueSyncPanel?.configure(async(path,options={})=>cloudflareApi(path,{...options,token:await cloudflareEnsureSession()}),fresh);}
        });

        closeAllAdminSections();
        setupAdminAccordionLazyLoad();

        if (scrollToPanel) {
          // Przycisk pozostaje skrótem do początku stale widocznego panelu.
          requestAnimationFrame(()=>requestAnimationFrame(()=>{
            panel.scrollIntoView({
              behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
              block:"start"
            });
          }));
        }

        const adminNeedsRequest =
          !adminWarmLoadedAt ||
          Date.now() - adminWarmLoadedAt >= 30000;

        if (
          adminNeedsRequest &&
          el("admin-status")
        ) {
          el("admin-status").textContent =
            "⏳ Ładowanie panelu administratora...";
        }

        if (adminNeedsRequest) {
          withRuntimeLoader(
            () => warmAdminData({
              silent:false
            }),
            "🛠️ Odświeżam panel Admina...",
            ['🥫 Admin gdzieś zapodział puszki z serwera...','🧹 Odkurzam ostatnie zakamarki panelu...','🍺 Panel Admina robi dolewkę...','🥴 Backend twierdzi, że już prawie...']
          );
        } else {
          warmAdminData({
            silent:false
          });
        }
      }
    };
    el("account-admin-open")?.addEventListener("click",()=>openAccountAdminPanel(true));
    if (account.admin) openAccountAdminPanel(false);
  }

  async function warmAdminData(options={}) {
    const force =
      Boolean(options.force);

    const silent =
      Boolean(options.silent);

    if (
      !force &&
      adminWarmLoadedAt &&
      Date.now() - adminWarmLoadedAt < 30000
    ) {
      return true;
    }

    if (adminWarmPromise) {
      return adminWarmPromise;
    }

    if (!playerAccountSessionToken()) {
      return false;
    }

    adminWarmPromise =
      (async () => {
        const previousSilent =
          adminWarmSilent;

        adminWarmSilent =
          silent;

        const results =
          await Promise.allSettled([
            loadAccountAdminPermissions(),
            loadAdminDashboardStatus()
          ]);

        const anyOk =
          results.some(
            item =>
              item.status === "fulfilled"
          );

        if (anyOk) {
          adminWarmLoadedAt =
            Date.now();

          const adminStatus =
            el("admin-status");

          if (
            adminStatus &&
            adminStatus.textContent
              .includes("Ładowanie panelu administratora")
          ) {
            adminStatus.textContent = "";
          }
        }

        adminWarmSilent =
          previousSilent;

        return anyOk;
      })();

    try {
      return await adminWarmPromise;
    } finally {
      adminWarmPromise = null;
    }
  }


  let accountAdminPlayersCache = null;
let accountAdminPlayersCacheAt = 0;
let accountAdminPlayersCacheToken = "";
let accountAdminPlayersInFlight = null;

const ACCOUNT_ADMIN_PLAYERS_TTL_MS =
  60 * 1000;

async function fetchAccountAdminPlayers(
  options={}
) {
  const force =
    Boolean(options.force);

  const token =
    playerAccountSessionToken();
  const sessionEpoch = playerAccountSessionEpoch;

  if (!token) {
    accountAdminPlayersCache = null;
    accountAdminPlayersCacheAt = 0;
    accountAdminPlayersCacheToken = "";
    accountAdminPlayersInFlight = null;
    return null;
  }

  if (
    !force &&
    accountAdminPlayersCache &&
    accountAdminPlayersCacheToken === token &&
    Date.now() - accountAdminPlayersCacheAt <
      ACCOUNT_ADMIN_PLAYERS_TTL_MS
  ) {
    return accountAdminPlayersCache;
  }

  if (accountAdminPlayersInFlight) {
    return accountAdminPlayersInFlight;
  }

  const requestPromise = (async () => {
        const result = await cloudflareApi("/admin/accounts",{
          token:await cloudflareEnsureSession()
        });

        if (!playerAccountSessionIsCurrent(token,sessionEpoch)) {
          return null;
        }

        if (
          result &&
          result.ok
        ) {
          accountAdminPlayersCache =
            result;

          accountAdminPlayersCacheAt =
            Date.now();

          accountAdminPlayersCacheToken =
            token;
        }

        return result;
    })();

  accountAdminPlayersInFlight = requestPromise;

  try {
    return await requestPromise;
  } finally {
    if (accountAdminPlayersInFlight === requestPromise) {
      accountAdminPlayersInFlight = null;
    }
  }
}


async function loadAccountAdminPermissions(
  options={}
) {
    const holder =
      el("account-admin-permissions");

    if (!holder) return;

    const sessionToken = playerAccountSessionToken();
    const sessionEpoch = playerAccountSessionEpoch;

    try {
      const result =
        await fetchAccountAdminPlayers({
          force:
            Boolean(options.force)
        });

      if (!playerAccountSessionIsCurrent(sessionToken,sessionEpoch)) return;

      if (
        !result ||
        !result.ok
      ) {
        throw new Error(
          result &&
          result.error
            ? result.error
            : "Brak dostępu."
        );
      }

      // v20.9 — ta sama lista graczy zasila również
      // "Kody kont i reset hasła". Nie zależymy już od tego,
      // czy wcześniej załadowano dane Wpłat/Spółki.
      const salaryPlayerSelect =
        el("admin-salary-player");

      if (salaryPlayerSelect) {
        const previous =
          salaryPlayerSelect.value;

        salaryPlayerSelect.innerHTML =
          result.players
            .slice()
            .sort(
              (a,b) =>
                String(a.nick || "")
                  .localeCompare(
                    String(b.nick || ""),
                    "pl"
                  )
            )
            .map(
              player => `
                <option
                  value="${escapeHtml(player.nick)}"
                  data-account-active="${player.accountActive ? "1" : "0"}"
                  data-account-sessions="${Number(player.sessions) || 0}">
                  ${escapeHtml(player.nick)}
                </option>
              `
            )
            .join("");

        if (
          previous &&
          Array.from(
            salaryPlayerSelect.options
          ).some(
            option =>
              option.value === previous
          )
        ) {
          salaryPlayerSelect.value =
            previous;
        }

        refreshAdminAccountCodeStatus();
      }


      holder.innerHTML = `
        <div class="admin-player-permissions-head">
          <b>🛠 Uprawnienia graczy</b>
          <span class="muted">
            Role Admina i Oficera oraz aktywne sesje kont.
          </span>
        </div>

        <div class="admin-player-permissions-list">
          ${
            result.players
              .map(player => `
                <div class="account-admin-player${player.accountActive ? " account-active" : " account-inactive"}">
                  <div class="admin-player-identity">
                    <div class="admin-player-name-row">
                      <b>${escapeHtml(player.nick)}</b>
                      <span class="admin-player-role ${player.admin ? "admin" : player.officer ? "officer" : "player"}">${player.admin ? (Number(player.adminTier)>=2 ? "🛠 Administrator T2" : "🛠 Administracja") : player.officer ? "🎖 Oficer" : "👤 Gracz"}</span>
                    </div>
                    <div class="admin-player-badges">
                      <span class="admin-player-state ${player.accountActive ? "active" : "inactive"}">${player.accountActive ? "● Konto aktywne" : "○ Konto nieaktywne"}</span>
                      <span class="admin-player-sessions">📱 ${Number(player.sessions) || 0} ${Number(player.sessions)===1 ? "sesja" : "sesji"}</span>
                    </div>
                    <small class="admin-player-last-activity">🕒 Ostatnia aktywność: <b>${escapeHtml(adminLastActivityLabel(player.lastActivity))}</b></small>
                  </div>

                  <div class="admin-player-actions">
                    <button class="admin-player-role-action" data-account-admin-toggle="${escapeHtml(player.nick)}" data-enabled="${player.admin ? 1 : 0}">${player.admin ? "✓ Administracja" : "Nadaj Admina"}</button>
                    <button class="admin-player-role-action" data-account-officer-toggle="${escapeHtml(player.nick)}" data-enabled="${player.officer ? 1 : 0}">${player.officer ? "✓ Oficer" : "Nadaj Oficera"}</button>
                    <button class="admin-player-session-action" data-account-logout="${escapeHtml(player.nick)}">🚫 Wyloguj sesje</button>
                    <button type="button" class="admin-player-edit-action" data-account-rename-player="${escapeHtml(player.nick)}">✏️ Zmień nick</button>
                    <button type="button" class="account-player-delete" data-account-delete-player="${escapeHtml(player.nick)}">🗑 Usuń</button>
                  </div>
                </div>
              `)
              .join("")
          }
        </div>
      `;

      holder
        .querySelectorAll(
          "[data-account-admin-toggle]"
        )
        .forEach(button => {
          button.onclick =
            async () => {
              criticalOperationStart(
                "🛠 Zmieniam uprawnienia Admina…",
                "Zapisuję zmianę uprawnień gracza."
              );

              try {
                await confirmedAdminMutationPost(
                  "accountAdminSetPermission",
                  {
                    action:
                      "accountAdminSetPermission",
                    sessionToken:
                      playerAccountSessionToken(),
                    nick:
                      button.dataset.accountAdminToggle,
                    enabled:
                      button.dataset.enabled !== "1"
                  },
                  {token:playerAccountSessionToken()}
                );

              accountAdminPlayersCacheAt = 0;

              // Bez sztucznego dodatkowego 400 ms.
              await loadAccountAdminPermissions({
                force:true
              });
              } finally {
                criticalOperationFinish();
              }
            };
        });

      holder
        .querySelectorAll(
          "[data-account-officer-toggle]"
        )
        .forEach(button => {
          button.onclick =
            async () => {
              criticalOperationStart(
                "🎖 Zmieniam uprawnienia Oficera…",
                "Zapisuję zmianę niższej rangi gracza."
              );

              try {
                await confirmedAdminMutationPost(
                  "accountAdminSetOfficer",
                  {
                    action:"accountAdminSetOfficer",
                    sessionToken:playerAccountSessionToken(),
                    nick:button.dataset.accountOfficerToggle,
                    enabled:button.dataset.enabled !== "1"
                  },
                  {token:playerAccountSessionToken()}
                );

                accountAdminPlayersCacheAt = 0;
                await loadAccountAdminPermissions({force:true});
              } finally {
                criticalOperationFinish();
              }
            };
        });

      holder
        .querySelectorAll(
          "[data-account-logout]"
        )
        .forEach(button => {
          button.onclick =
            async () => {
              const nick =
                button.dataset.accountLogout;

              if (
                !confirm(
                  `Wylogować ${nick} ze wszystkich sesji?`
                )
              ) {
                return;
              }

              criticalOperationStart(
                "🚫 Wylogowuję sesje gracza…",
                "Unieważniam aktywne sesje tego konta."
              );

              try {
                await confirmedAdminMutationPost(
                  "accountAdminLogoutAll",
                  {
                    action:
                      "accountAdminLogoutAll",
                    sessionToken:
                      playerAccountSessionToken(),
                    nick
                  },
                  {token:playerAccountSessionToken()}
                );

              accountAdminPlayersCacheAt = 0;

              await loadAccountAdminPermissions({
                force:true
              });
              } finally {
                criticalOperationFinish();
              }
            };
        });

      holder
        .querySelectorAll(
          "[data-account-rename-player]"
        )
        .forEach(button => {
          button.onclick =
            async () => {
              await renameAdminPlayer(
                button.dataset.accountRenamePlayer
              );
            };
        });

      holder
        .querySelectorAll(
          "[data-account-delete-player]"
        )
        .forEach(button => {
          button.onclick =
            async () => {
              const nick =
                button.dataset
                  .accountDeletePlayer;

              await deleteAdminPlayer(
                nick
              );

              // deleteAdminPlayer odświeża stare źródło danych;
              // tu odświeżamy również nową, wspólną listę Gracze.
              loadAccountAdminPermissions();
            };
        });

    } catch (err) {
      holder.innerHTML = `
        <div class="muted">
          ${escapeHtml(
            err.message ||
            "Nie udało się pobrać uprawnień."
          )}
        </div>
      `;
    }
  }

  async function companySalaryPostAction(
    action,
    data={}
  ) {
    if (action !== "companySetSalaryWaiver") {
      throw new Error("Nieznana operacja Spółki.");
    }
    return cloudflareApi("/company/salary-waiver",{
      method:"POST",
      token:await cloudflareEnsureSession(),
      body:{waived:Boolean(data.waived),requestId:makeRecipeNonce()}
    });
  }

  async function companySalaryIdentityStatus() {
    const account =
      await playerAccountStatus();

    if (!account) {
      return null;
    }

    return {
      ok:true,
      authenticated:true,
      nick:account.nick,
      expiresAt:account.expiresAt
    };
  }

  function pollPercent(
    count,
    total
  ) {
    return total
      ? Math.round(
          count /
          total *
          100
        )
      : 0;
  }

  let gangPollsLoadInFlight = null;
  let gangPollsCache = null;
  let gangPollsCacheAt = 0;
  let gangPollsCacheToken = "";
  const GANG_POLLS_CACHE_TTL_MS = 60 * 1000;

  function invalidateGangPollsCache() {
    gangPollsCache = null;
    gangPollsCacheAt = 0;
    gangPollsCacheToken = "";
  }

  async function fetchGangPollsPayload(options={}) {
    const force = Boolean(options.force);
    const token = playerAccountSessionToken();
    const sessionEpoch = playerAccountSessionEpoch;

    if (!token) {
      invalidateGangPollsCache();
      return null;
    }

    if (
      !force &&
      gangPollsCache &&
      gangPollsCacheToken === token &&
      Date.now() - gangPollsCacheAt < GANG_POLLS_CACHE_TTL_MS
    ) {
      return gangPollsCache;
    }

    if (gangPollsLoadInFlight) {
      return gangPollsLoadInFlight;
    }

    const requestPromise = (async () => {
        const payload = await cloudflareApi("/gang/polls",{
          token:await cloudflareEnsureSession()
        });

        if (!playerAccountSessionIsCurrent(token,sessionEpoch)) {
          return null;
        }

        if (payload && payload.ok !== false) {
          gangPollsCache = payload;
          gangPollsCacheAt = Date.now();
          gangPollsCacheToken = token;
        }

        return payload;
    })();

    gangPollsLoadInFlight = requestPromise;

    try {
      return await requestPromise;
    } finally {
      if (gangPollsLoadInFlight === requestPromise) {
        gangPollsLoadInFlight = null;
      }
    }
  }

  async function loadGangPolls(options={}) {
    const box =
      el("gang-polls-list");

    if (!box) return;

    const token = playerAccountSessionToken();
    const sessionEpoch = playerAccountSessionEpoch;

    try {
      const payload =
        await fetchGangPollsPayload(options);

      if (!playerAccountSessionIsCurrent(token,sessionEpoch)) return;

      const polls =
        Array.isArray(
          payload &&
          payload.polls
        )
          ? payload.polls
          : [];

      box.innerHTML =
        polls.length
          ? polls.map(poll => {
              const total =
                Number(
                  poll.totalVotes
                ) || 0;

              const isOpen =
                poll.status === "OPEN";

              return `
                <article class="poll-card ${isOpen ? "" : "closed"}">
                  <div class="poll-title">
                    ${escapeHtml(poll.title)}
                  </div>

                  <div class="poll-question">
                    ${escapeHtml(poll.question)}
                  </div>

                  ${
                    !payload.authenticated &&
                    isOpen
                      ? `
                          <div class="poll-auth-note">
                            🔐 Potwierdź swoją tożsamość w
                            <b>Gang → Ustawienia</b>,
                            aby zagłosować.
                          </div>
                        `
                      : ""
                  }

                  ${
                    poll.options
                      .map(
                        (option,index) => {
                          const count =
                            Number(
                              poll.counts &&
                              poll.counts[index]
                            ) || 0;

                          const pct =
                            pollPercent(
                              count,
                              total
                            );

                          const selected =
                            Number(
                              poll.myVote
                            ) === index;

                          return `
                            <div class="poll-option">
                              <button
                                type="button"
                                data-poll-id="${escapeHtml(poll.id)}"
                                data-poll-option="${index}"
                                class="${selected ? "selected" : ""}"
                                ${isOpen ? "" : "disabled"}>
                                ${selected ? "✅ " : ""}
                                ${escapeHtml(option)}
                              </button>

                              <div class="poll-bar">
                                <div style="width:${pct}%"></div>
                              </div>

                              <div class="poll-option-meta">
                                <span>${count} gł.</span>
                                <span>${pct}%</span>
                              </div>
                            </div>
                          `;
                        }
                      )
                      .join("")
                  }

                  <div class="muted">
                    Głosowało:
                    <b>${total}</b>
                    ·
                    ${
                      isOpen
                        ? "ankieta otwarta"
                        : "ankieta zamknięta"
                    }
                  </div>
                </article>
              `;
            }).join("")
          : `
              <div class="empty">
                Brak ankiet.
              </div>
            `;

      box
        .querySelectorAll(
          "[data-poll-id]"
        )
        .forEach(button => {
          button.addEventListener(
            "click",
            async () => {
              if (button.disabled) {
                return;
              }

              const account =
                await playerAccountStatus();

              if (!account) {
                window.alert(
                  "🔐 Zaloguj się na Konto, aby zagłosować."
                );
                return;
              }

              try {
                const pollId=button.dataset.pollId;
                const optionIndex=Number(button.dataset.pollOption);
                await cloudflareApi(`/gang/polls/${encodeURIComponent(pollId)}/vote`,{
                  method:"POST",token:await cloudflareEnsureSession(),body:{optionIndex,requestId:makeRecipeNonce()}
                });

                invalidateGangPollsCache();
                await loadGangPolls({force:true});
                achievementTrack(["gang_vote"]);

              } catch (err) {
                window.alert(
                  err.message ||
                  "Nie udało się zapisać głosu."
                );
              }
            }
          );
        });

    } catch (err) {
      box.innerHTML = `
        <div class="empty">
          Nie udało się pobrać ankiet.
        </div>
      `;
    }
  }

  async function renderCompanySalarySelfService(payload) {
    const box = el("company-salary-identity-box");
    const status = el("company-salary-self-status");

    if (!box) return;

    const identity = await companySalaryIdentityStatus();

    if (!identity) {
      box.innerHTML = `
        <div class="salary-identity-card">
          <b>🔐 Zaloguj się na swoje Konto</b>
          <p class="muted">
            Aby zarządzać własną pensją, zaloguj się w
            <b>Konto</b>.
          </p>
        </div>
      `;
      return;
    }

    const players = Array.isArray(payload && payload.players)
      ? payload.players
      : [];

    const player = players.find(item =>
      String(item.nick || "").trim().toLocaleLowerCase("pl-PL") ===
      String(identity.nick || "").trim().toLocaleLowerCase("pl-PL")
    );

    const eligible =
      player &&
      Number(
        player.salary
      ) > 0;

    const proposedWaived =
      Boolean(
        player &&
        player.salaryWaived
      );

    const requestedWaived =
      Boolean(
        player &&
        player.salaryWaived
      );

    const planPending =
      Boolean(
        player &&
        player.planPending
      );

    const money = value =>
      (Number(value) || 0).toLocaleString("pl-PL",{maximumFractionDigits:2}) + " zł";

    box.innerHTML = `
      <div class="salary-waiver-card ${proposedWaived ? "waived" : ""}">
        <b>💰 Twoja pensja — ${escapeHtml(identity.nick)}</b>

        ${
          eligible
            ? `
                <div class="finance-meta" style="margin-top:6px">
                  <span>Należna pensja: <strong>${money(player.salary)}</strong></span>
                  <span>🎮 Pensja: <strong>${money(player.payoutSalary ?? player.salary)}</strong></span>
                  ${proposedWaived ? `<span>💚 Fundusz: <strong>${money(player.waivedAmount)}</strong></span>` : ""}
                </div>

                <div class="salary-waiver-actions">
                  <div class="salary-waiver-note">
                    ${
                      planPending
                        ? (
                            requestedWaived
                              ? "💾 Zrzeczenie jest zapisane w planie proponowanym. Zacznie obowiązywać po ustawieniu pensji w grze przez Administrację."
                              : "💾 Pełna pensja jest zapisana w planie proponowanym. Zacznie obowiązywać po ustawieniu pensji w grze przez Administrację."
                          )
                        : (
                            requestedWaived
                              ? "Dobrowolnie zrzekasz się części pensji ponad minimalne 160 zł. Po wypłacie kwota trafi do Funduszu i zwiększy Twój wkład wraz z bonusem 1,4%."
                              : "Możesz zrzec się części pensji ponad minimalne 160 zł. Po wypłacie 100% tej kwoty trafi do Funduszu i zostanie doliczone do Twojego wkładu wraz z bonusem 1,4%."
                          )
                    }
                  </div>

                  <button
                    id="company-salary-waiver-toggle"
                    class="${requestedWaived ? "logout-btn" : "primary-btn"}"
                    type="button">
                    ${requestedWaived ? "↩️ Przywróć pensję" : "💚 Zrzekam się pensji"}
                  </button>
                </div>
              `
            : `<p class="muted">Nie masz obecnie naliczanej pensji udziałowca.</p>`
        }
      </div>
    `;

    el("company-salary-waiver-toggle")?.addEventListener("click",async event => {
      const button = event.currentTarget;
      const nextWaived =
        !requestedWaived;

      if (!window.confirm(
        nextWaived
          ? "Zrzec się pensji ponad minimalne 160 zł? Różnica trafi do Funduszu."
          : "Przywrócić pełną należną pensję?"
      )) return;

      setActionLoading(
        button,
        status,
        nextWaived ? "Zapisywanie rezygnacji..." : "Przywracanie pensji..."
      );

      try {
        await companySalaryPostAction("companySetSalaryWaiver",{
          identityToken:
            playerAccountSessionToken(),
          waived:nextWaived
        });

        status.textContent =
          "✅ Zapisano w planie proponowanym. Zmiana zacznie obowiązywać po ustawieniu pensji w grze przez Administrację.";

        await loadPayments({
          background:true,
          force:true
        });
      } catch (err) {
        status.textContent = err.message || "Nie udało się zapisać decyzji.";
      } finally {
        clearActionLoading(button);
      }
    });
  }


  function renderCompanySummary(payload) {
    const box = el("company-summary");
    if (!box) return;

    const players = Array.isArray(payload && payload.players)
      ? payload.players
      : [];

    const eligible = players
      .filter(player => Number(player.share) > 0 || Number(player.salary) > 0)
      .sort((a,b) => Number(b.contribution || 0) - Number(a.contribution || 0));

    const money = value =>
      (Number(value) || 0).toLocaleString("pl-PL",{maximumFractionDigits:2}) + " zł";

    const snapshotLabel =
      payload.snapshotUpdatedAtDisplay ||
      payload.updatedAtDisplay ||
      payload.updatedAt ||
      payload.saldoDate ||
      "—";

    box.innerHTML = `
      <div class="company-snapshot-info">
        💾 Wpłaty: snapshot z <strong>${escapeHtml(formatPaymentsDateTime(snapshotLabel))}</strong>
      </div>

      <p class="muted">Każdy otrzymuje 160 zł podstawy. Dodatek z pozostałej puli pensji zależy od dodatniego łącznego wkładu: salda wpłat, Funduszu i Wysypiska AI. Ujemne saldo wpłat pomniejsza tę sumę.</p>
      <div class="company-grid">
        <div class="company-stat"><small>Dzienny dochód</small><b>${money(payload.companyIncome)}</b></div>
        <div class="company-stat"><small>Budżet pensji 50%</small><b>${money(payload.salaryBudget)}</b></div>
        <div class="company-stat"><small>Rozwój 50%</small><b>${money(payload.developmentBudget)}</b></div>
        <div class="company-stat"><small>Osoby w planie pensji</small><b>${Number(payload.eligibleCount) || 0}</b></div>
      </div>

      ${
        Number(payload.waivedToFund) > 0
          ? `
              <div class="salary-fund-highlight company-fund-top">
                <strong>
                  💚 Dobrowolnie przekazane pensje:
                  +${money(payload.waivedToFund)}
                </strong>
                <br>
                <strong>
                  Fundusz łącznie z częścią rozwojową:
                  ${money(payload.fundTotal)}
                </strong>
              </div>
            `
          : ""
      }

      <div
        id="company-salary-self-service"
        class="salary-self-service company-salary-top">
        <div id="company-salary-identity-box">
          <div class="muted">
            Przygotowuję Twoją pensję...
          </div>
        </div>
        <div
          id="company-salary-self-status"
          class="submit-status"></div>
      </div>

      <h3 class="company-shares-title">
        Udziały i przewidywane pensje
      </h3>

      <div class="company-list">
        ${
          eligible.length
            ? eligible.map(player => `
                <div class="finance-player-row credit">
                  <div class="finance-name">
                    ${escapeHtml(player.nick)}
                    ${player.salaryWaived ? `<span class="salary-waived-badge">💚 pensja dla Funduszu</span>` : ""}
                    ${
                      player.waiverPending
                        ? `
                            <span class="company-waiver-pending">
                              ${
                                player.requestedSalaryWaived
                                  ? "💾 zrzeczenie od następnego przeliczenia"
                                  : "💾 pełna pensja od następnego przeliczenia"
                              }
                            </span>
                          `
                        : ""
                    }
                  </div>

                  <div class="finance-meta">
                    <span>🏢 Wkład: <strong>${money(player.contribution)}</strong></span>
                  </div>

                  <div class="company-contribution-breakdown">
                    Wpłaty ${money(player.paymentsContribution)}
                    · Fundusz ${money(player.fundGiven)}
                    · Bonus ${money(player.fundBonus)}
                    · ♻️ All Inclusive ${money(player.aiDumpContribution)}
                  </div>

                  <div class="finance-meta company-salary-line">
                    <span>Udział: <strong>${(Number(player.share || 0)*100).toLocaleString("pl-PL",{minimumFractionDigits:2,maximumFractionDigits:2})}%</strong></span>
                    <span>💰 Należna: <strong>${money(player.salary)}</strong></span>

                    ${
                      player.salaryWaived
                        ? `
                            <span>🎮 Pensja: <strong>${money(player.payoutSalary)}</strong></span>
                            <span>💚 Fundusz: <strong>${money(player.waivedAmount)}</strong></span>
                          `
                        : ""
                    }
                  </div>
                </div>
              `).join("")
            : `<div class="empty">Brak graczy w planie pensji.</div>`
        }
      </div>

      <p class="muted" style="margin-top:10px">
        Dobrowolnie zrzeczona część pensji trafia w 100% do Funduszu i jest zapisywana jako wkład gracza.
        Do niej doliczany jest bonus 1,4%. Ucięte grosze pozostają w Funduszu Spółki, ale nie są przypisywane graczowi.
        Udział jest liczony z łącznego wkładu według wagi wkład<sup>0,8</sup>.
        Widoczne kwoty są planem proponowanym; wypłata 03:00 jest rozliczana według ostatniego planu potwierdzonego przez Administrację.
        Zmiana zrzeczenia zaczyna obowiązywać dopiero po następnym przeliczeniu pensji przez Administrację.
      </p>
    `;

    renderCompanySalarySelfService(payload);
  }

  function gangFormatNumber(value) {
    return (Number(value) || 0).toLocaleString(
      "pl-PL",
      {maximumFractionDigits:2}
    );
  }

  function renderGangGoal(payload) {
    const box = el("gang-goal-content");
    if (!box) return;
const goal = payload && payload.goal;

    if (!goal) {
      box.innerHTML = `
        <div class="empty">
          🎯 Administrator nie ustawił jeszcze aktywnego celu gangu.
        </div>
      `;
      return;
    }

    const current = Math.max(0, Number(goal.current) || 0);
    const target = Math.max(0, Number(goal.target) || 0);
    const percent = target > 0
      ? Math.max(0, Math.min(100, current / target * 100))
      : 0;
    const unit = String(goal.unit || "").trim();
    const suffix = unit ? ` ${escapeHtml(unit)}` : "";

    box.innerHTML = `
      <div class="gang-goal-card">
        <div class="muted">🎯 Aktualny cel</div>
        <h3 style="margin:4px 0 6px">
          ${escapeHtml(goal.title)}
        </h3>

        <div>
          <b>${gangFormatNumber(current)}${suffix}</b>
          /
          ${gangFormatNumber(target)}${suffix}
        </div>

        <div class="gang-progress-track">
          <div
            class="gang-progress-fill"
            style="width:${percent}%">
          </div>
        </div>

        <div class="muted">
          ${percent.toFixed(1).replace(".",",")}% ukończone
          ${current < target
            ? ` · brakuje ${gangFormatNumber(target-current)}${suffix}`
            : " · ✅ cel osiągnięty"}
        </div>
      </div>
    `;
  }

  function gangAnnouncementDate(timestamp) {
    const date = new Date(Number(timestamp));
    if (!Number.isFinite(date.getTime())) return "";

    return date.toLocaleString(
      "pl-PL",
      {
        day:"2-digit",
        month:"2-digit",
        year:"numeric",
        hour:"2-digit",
        minute:"2-digit"
      }
    );
  }

  let gangGoalInFlight = null;
  let gangAnnouncementsInFlight = null;
  let gangGoalCache = null;
  let gangGoalCacheAt = 0;
  let gangAnnouncementsCache = null;
  let gangAnnouncementsCacheAt = 0;
  const GANG_CONTENT_TTL_MS = 2 * 60 * 1000;

  async function loadGangGoal(options={}) {
    if (!options.force && gangGoalCache && Date.now()-gangGoalCacheAt<GANG_CONTENT_TTL_MS) {
      renderGangGoal(gangGoalCache);
      achievementTrack(["gang_goal"]);
      return gangGoalCache;
    }
    if (gangGoalInFlight) return gangGoalInFlight;

    gangGoalInFlight = (async () => {
      const token = gangToken();
      if (!token) return null;

      const payload = await cloudflareApi("/gang/goal",{
        token:await cloudflareEnsureSession()
      });
      if (!payload || !payload.ok) {
        throw new Error(payload && payload.error ? payload.error : "Nie udało się pobrać celu.");
      }
      gangGoalCache=payload;
      gangGoalCacheAt=Date.now();
      renderGangGoal(payload);
      achievementTrack(["gang_goal"]);
      return payload;
    })();

    try { return await gangGoalInFlight; }
    finally { gangGoalInFlight = null; }
  }

  async function loadGangAnnouncements(options={}) {
    if (!options.force && gangAnnouncementsCache && Date.now()-gangAnnouncementsCacheAt<GANG_CONTENT_TTL_MS) {
      renderGangAnnouncements(gangAnnouncementsCache);
      achievementTrack(["gang_announcements"]);
      return gangAnnouncementsCache;
    }
    if (gangAnnouncementsInFlight) return gangAnnouncementsInFlight;

    gangAnnouncementsInFlight = (async () => {
      const token = gangToken();
      if (!token) return null;

      const payload = await cloudflareApi("/gang/announcements",{
        token:await cloudflareEnsureSession()
      });
      if (!payload || !payload.ok) {
        throw new Error(payload && payload.error ? payload.error : "Nie udało się pobrać ogłoszeń.");
      }
      gangAnnouncementsCache=payload;
      gangAnnouncementsCacheAt=Date.now();
      renderGangAnnouncements(payload);
      achievementTrack(["gang_announcements"]);
      return payload;
    })();

    try { return await gangAnnouncementsInFlight; }
    finally { gangAnnouncementsInFlight = null; }
  }

  function renderGangAnnouncements(payload) {
    const box = el("gang-announcements-content");
    if (!box) return;

    const announcements =
      Array.isArray(payload && payload.announcements)
        ? payload.announcements
        : [];

    box.innerHTML = announcements.length
      ? announcements.map(item => `
          <article class="announcement-card ${item.important ? "important" : ""}">
            <div class="announcement-meta">
              <span>
                ${item.important ? "📌 Ważne" : "📢 Ogłoszenie"}
              </span>
              <span>${escapeHtml(gangAnnouncementDate(item.createdAt))}</span>
            </div>
            <div style="white-space:pre-wrap">
              ${escapeHtml(item.text)}
            </div>
          </article>
        `).join("")
      : `
          <div class="empty">
            📢 Brak aktywnych ogłoszeń.
          </div>
        `;
  }

  function renderGangPayload(payload) {
    if (!payload) return;

    if (experimentalUiAllowed()) {
      const testState=experimentalUiTestState();
      let cleared=false;
      const paymentUpdated=Date.parse(payload.updatedAt||""),aiUpdated=Date.parse(payload.aiDump?.updatedAt||"");
      if(testState.paymentDebtReportedAt&&paymentUpdated>Number(testState.paymentDebtReportedAt)){
        delete testState.paymentDebt;delete testState.paymentDebtReportedAt;cleared=true;
      }
      if(testState.aiBlockedReportedAt&&aiUpdated>Number(testState.aiBlockedReportedAt)){
        delete testState.aiBlocked;delete testState.aiBlockedReportedAt;cleared=true;
      }
      if(cleared){
        localStorage.setItem(EXPERIMENTAL_UI_TEST_KEY,JSON.stringify(testState));
        experimentalUiSyncTestControls();
      }
    }

    renderCompanySummary(payload);

    const players =
      Array.isArray(payload.players)
        ? payload.players
        : [];

    el("payments-date").textContent =
      formatPaymentsDateTime(
        payload.updatedAtDisplay ||
        payload.updatedAt ||
        payload.saldoDate
      );

    const aiDumpDate = payload.aiDump && (
      payload.aiDump.updatedAt ||
      payload.aiDump.snapshotDate
    );
    el("payments-ai-date").textContent = formatPaymentsDateTime(aiDumpDate);

    el("payments-count").textContent =
      `Graczy: ${players.length}`;

    const rankedPlayers =
      players
        .slice()
        .sort((a,b) =>
          (Number(b.saldo) || 0) -
          (Number(a.saldo) || 0)
          ||
          String(a.nick || "")
            .localeCompare(
              String(b.nick || ""),
              "pl"
            )
        );

    el("payments-list").innerHTML =
      rankedPlayers.length
        ? rankedPlayers
            .map((player,index) =>
              paymentsRow(player,index)
            )
            .join("")
        : `<div class="empty">Brak danych do wyświetlenia.</div>`;
    experimentalUiRefreshAttention();
  }

  let paymentsLoadInFlight = null;

  async function loadPayments(options={}) {
    const force =
      Boolean(options.force);

    if (paymentsLoadInFlight) {
      if (force) {
        // Czekamy aż poprzednie pobranie się skończy i wykonujemy
        // jeszcze jedno świeże pobranie. To ważne m.in. po zmianie
        // zrzeczenia pensji, aby użytkownik od razu zobaczył nowy stan.
        try {
          await paymentsLoadInFlight;
        } catch (err) {
          // Kolejny request poniżej i tak pobierze świeży stan.
        }
      } else {
        if (latestGangPayload) {
          renderGangPayload(latestGangPayload);
        }
        return paymentsLoadInFlight;
      }
    }

    const requestPromise = (async () => {

    const token = gangToken();
    const sessionEpoch = playerAccountSessionEpoch;

    if (!token) {
      showPaymentsLogin();
      return;
    }

    const background = Boolean(options.background);

    if (!background) {
      showPaymentsContent();
    }

    if (latestGangPayload) {
      renderGangPayload(latestGangPayload);
    }

    if (!background) {
      el("payments-status").textContent =
        latestGangPayload
          ? ""
          : "Pobieranie danych...";
    }

    try {

      const payload = await cloudflareApi("/payments",{
        token:await cloudflareEnsureSession()
      });

      if (!playerAccountSessionIsCurrent(token,sessionEpoch)) {
        return null;
      }

      if (!payload || !payload.ok) {

        if (
          payload &&
          String(payload.error || "").toLowerCase().includes("brak dostępu")
        ) {
          setPlayerAccountSessionToken("");

          el("gang-tabs").hidden =
            true;

          showToolView(
            "gang-gate-view",
            "gang"
          );

          return;
        }

        throw new Error(
          payload && payload.error
            ? payload.error
            : "Nie udało się pobrać wpłat."
        );
      }

      latestGangPayload = payload;
      latestGangPayloadAt = Date.now();
      renderGangPayload(payload);

      if (!background) {
        el("payments-status").textContent = "";
      }

    } catch (err) {

      const message =
        err && err.message
          ? err.message
          : "Nie udało się pobrać danych Gangu.";

      if (!background) {
        el("payments-status").textContent = message;
      }

      if (!latestGangPayload) {
        const companyBox = el("company-summary");
        if (companyBox) {
          companyBox.innerHTML = `
            <div class="empty">
              Nie udało się pobrać danych Spółki.<br>
              <small>${escapeHtml(message)}</small>
            </div>
          `;
        }
      }
    }
  
    })();

    paymentsLoadInFlight = requestPromise;

    try {
      return await requestPromise;
    } finally {
      if (paymentsLoadInFlight === requestPromise) {
        paymentsLoadInFlight = null;
      }
    }
  }

  function urlBase64Bytes(value) {
    const padded=String(value||"").replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(String(value||"").length/4)*4,"=");
    const raw=atob(padded);return Uint8Array.from(raw,char=>char.charCodeAt(0));
  }

  async function markAnnouncementRead(id) {
    if(!id)return;
    await cloudflareApi(`/gang/announcements/${encodeURIComponent(id)}/read`,{method:"POST",token:await cloudflareEnsureSession(),body:{}});
    gangAnnouncementsCache=null;gangAnnouncementsCacheAt=0;
  }

  function showImportantAnnouncementPopup(item) {
    if(!item||document.querySelector(".announcement-popup-backdrop"))return;
    const backdrop=document.createElement("div");backdrop.className="announcement-popup-backdrop";
    backdrop.innerHTML=`<section class="announcement-popup" role="dialog" aria-modal="true" aria-labelledby="important-announcement-title">
      <h2 id="important-announcement-title">📌 Ważne ogłoszenie</h2>
      <div class="announcement-popup-body">${escapeHtml(item.text)}</div>
      <div class="announcement-popup-actions"><button type="button" class="primary-btn" data-announcement-close>Rozumiem</button></div>
    </section>`;
    document.body.appendChild(backdrop);
    backdrop.querySelector("[data-announcement-close]")?.addEventListener("click",async()=>{
      backdrop.remove();try{await markAnnouncementRead(item.id);}catch{}
    });
  }

  async function checkImportantAnnouncement() {
    if(!playerAccountSessionToken())return;
    try{
      const payload=await cloudflareApi("/gang/announcements",{token:await cloudflareEnsureSession()});
      if(!payload||!payload.ok)return;
      gangAnnouncementsCache=payload;gangAnnouncementsCacheAt=Date.now();
      const requested=new URL(location.href).searchParams.get("announcement");
      if(requested){
        const item=requested==="latest"?(payload.announcements||[]).find(entry=>entry.important):(payload.announcements||[]).find(entry=>entry.id===requested);
        if(item)await markAnnouncementRead(item.id);
        history.replaceState(null,"",location.pathname+location.hash);
        showToolView("announcements-view","gang");
        await loadGangAnnouncements({force:true});
        return;
      }
      if(payload.pendingImportant)showImportantAnnouncementPopup(payload.pendingImportant);
    }catch{}
  }

  async function configureNotificationControls() {
    const toggle=el("account-notifications-enabled"),button=el("account-notifications-device"),note=el("account-notifications-note");
    if(!toggle||!button)return;
    if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window)){
      toggle.disabled=true;button.disabled=true;if(note)note.textContent="To urządzenie nie obsługuje powiadomień aplikacji.";return;
    }
    try{
      const payload=await cloudflareApi("/gang/announcements",{token:await cloudflareEnsureSession()});
      toggle.checked=payload.notifications?.enabled!==false;
      button.textContent=payload.notifications?.subscribed&&Notification.permission==="granted"?"✅ Powiadomienia aktywne na tym urządzeniu":"🔔 Aktywuj na tym urządzeniu";
      toggle.onchange=async()=>{await cloudflareApi("/notifications/preference",{method:"POST",token:await cloudflareEnsureSession(),body:{enabled:toggle.checked}});if(note)note.textContent=toggle.checked?"Powiadomienia są dozwolone na koncie.":"Powiadomienia zostały wyłączone na koncie.";};
      button.onclick=async()=>{
        button.disabled=true;try{
          const permission=await Notification.requestPermission();if(permission!=="granted")throw new Error("Telefon nie udzielił zgody na powiadomienia.");
          const registration=await navigator.serviceWorker.ready;
          let subscription=await registration.pushManager.getSubscription();
          if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64Bytes(payload.notifications.publicKey)});
          await cloudflareApi("/notifications/subscription",{method:"POST",token:await cloudflareEnsureSession(),body:subscription.toJSON()});
          toggle.checked=true;await cloudflareApi("/notifications/preference",{method:"POST",token:await cloudflareEnsureSession(),body:{enabled:true}});
          button.textContent="✅ Powiadomienia aktywne na tym urządzeniu";if(note)note.textContent="Ogłoszenia i osobiste przypomnienia będą przychodziły na ten telefon.";
        }catch(error){if(note)note.textContent=error.message||"Nie udało się aktywować powiadomień.";}finally{button.disabled=false;}
      };
    }catch(error){if(note)note.textContent=error.message||"Nie udało się pobrać ustawień.";}
  }

  function setupPayments() {
    el("payments-refresh")?.addEventListener("click",async ()=>{
      await openGangModule(
        "payments-view",
        {forceRefresh:true}
      );
    });

    el("payments-list")?.addEventListener("click",async event=>{
      const button=event.target.closest("[data-debt-declare]");
      if(!button)return;
      const kind=button.dataset.debtDeclare;
      if(kind!=="payments"&&kind!=="ai_dump")return;
      const status=el("payments-status");
      button.disabled=true;
      try {
        if(button.dataset.debtTest==="1"&&experimentalUiAllowed()){
          const state=experimentalUiTestState();
          state[kind==="payments"?"paymentDebtReportedAt":"aiBlockedReportedAt"]=Date.now();
          localStorage.setItem(EXPERIMENTAL_UI_TEST_KEY,JSON.stringify(state));
          if(latestGangPayload)renderGangPayload(latestGangPayload);
          if(status)status.textContent="🧪 To była symulacja na tym urządzeniu. Prawdziwe saldo i deklaracje nie zostały zmienione.";
        } else {
          await cloudflareApi("/payments/debt-declaration",{
            method:"POST",token:await cloudflareEnsureSession(),body:{kind,requestId:makeNonce()}
          });
          await loadPayments({background:true,force:true});
          if(status)status.textContent=kind==="payments"
            ? "✅ Zgłoszono uregulowanie wpłaty. Saldo zmieni się dopiero po nowej aktualizacji wpłat."
            : "✅ Zgłoszono uzupełnienie punktów AI. Saldo zmieni się dopiero po nowej aktualizacji Wysypiska AI.";
        }
      } catch(error) {
        button.disabled=false;
        if(status)status.textContent=error?.message||"Nie udało się zapisać zgłoszenia.";
      }
    });

    el("gang-tabs").hidden = true;
  }


  // ============================================================
// PANEL ADMINISTRATORA
// ============================================================

let adminPaymentsSnapshot = null;
let latestGangPayload = null;
let latestGangPayloadAt = 0;
const GANG_PAYLOAD_TTL_MS = 10 * 60 * 1000;
let gangSessionValidationAt = 0;
let buildActiveTab="editor";

function ensureModuleAdminTools(viewId,id,title,subtitle,position="bottom") {
  const view=el(viewId);
  const host=view?.querySelector(":scope > .panel > .panel-body")||view;
  if(!host)return null;
  let section=el(id);
  if(!section){
    section=document.createElement("section");
    section.id=id;
    section.className="module-admin-tools";
    section.hidden=true;
    section.innerHTML=`<div class="module-admin-tools-head"><span>🛠️</span><div><strong>${escapeHtml(title)}</strong><small>${escapeHtml(subtitle)}</small></div></div><div class="module-admin-tools-body"></div>`;
    if(position==="top")host.prepend(section);
    else host.appendChild(section);
  }
  return section.querySelector(".module-admin-tools-body");
}

function moveAdminSectionToModule(sectionId,body) {
  const section=el(sectionId);
  if(!section||!body)return;
  section.hidden=false;
  body.appendChild(section);
}

function setupContextualAdminTools() {
  const source=el("admin-section-payments"),sourceBody=source?.querySelector(":scope > .admin-accordion-body");
  const paymentsBody=el("payments-admin-tools-body"),companyBody=el("company-admin-tools-body");
  if(sourceBody&&paymentsBody&&companyBody){
    const companyTools=sourceBody.querySelector(":scope > .admin-company-settings");
    if(companyTools)companyBody.appendChild(companyTools);
    Array.from(sourceBody.children).forEach(node=>paymentsBody.appendChild(node));
    source.hidden=true;
  }
  const paymentsTools=el("payments-admin-tools"),paymentsContent=el("payments-content");
  if(paymentsTools&&paymentsContent)paymentsContent.before(paymentsTools);
  const companyToolsHost=el("company-admin-tools"),companySummary=el("company-summary");
  if(companyToolsHost&&companySummary)companySummary.before(companyToolsHost);

  const distilleryBody=ensureModuleAdminTools("distillery-admin-view","distillery-admin-tools","Narzędzia administratora","Akceptacja receptur i aktywne rezerwacje");
  moveAdminSectionToModule("admin-section-submissions",distilleryBody);
  moveAdminSectionToModule("admin-section-reservations",distilleryBody);
  moveAdminSectionToModule("admin-section-builds",el("builds-admin-tools")?.querySelector(".module-admin-tools-body"));
  moveAdminSectionToModule("admin-section-polls",ensureModuleAdminTools("polls-view","polls-admin-tools","Zarządzanie ankietami","Tworzenie i zamykanie ankiet gangu","top"));
  moveAdminSectionToModule("admin-section-goal",ensureModuleAdminTools("goals-view","goals-admin-tools","Zarządzanie celami gangu","Edycja i usuwanie aktualnego celu","top"));
  moveAdminSectionToModule("admin-section-announcements",ensureModuleAdminTools("announcements-view","announcements-admin-tools","Zarządzanie ogłoszeniami","Dodawanie i moderacja komunikatów gangu","top"));

  const oldGangTools=document.querySelector("#admin-content .admin-gang-tools");
  if(oldGangTools&&!oldGangTools.querySelector("details"))oldGangTools.hidden=true;
  syncFinanceAdminToolsVisibility(cachedAccountStatus);
}

function syncFinanceAdminToolsVisibility(account=cachedAccountStatus) {
  const visible=Boolean(account&&account.admin&&playerAccountSessionToken());
  ["payments-admin-tools","company-admin-tools","distillery-admin-tools","polls-admin-tools","goals-admin-tools","announcements-admin-tools"].forEach(id=>{
    const section=el(id);if(section)section.hidden=!visible;
  });
  const distilleryAdminTab=document.querySelector('[data-subtab="distillery-admin-view"]');
  if(distilleryAdminTab)distilleryAdminTab.hidden=!visible;
  const buildsAdminTab=document.querySelector('[data-build-tab="admin"]');
  if(buildsAdminTab)buildsAdminTab.hidden=!visible;
  const buildsAdminTools=el("builds-admin-tools");
  if(buildsAdminTools)buildsAdminTools.hidden=!visible||buildActiveTab!=="admin";
}


// ============================================================
// v20.74 — CENTRALNA INVALIDACJA CACHE
// ============================================================

function invalidateAppCache(scope) {
  const scopes =
    Array.isArray(scope)
      ? scope
      : [scope];

  scopes.forEach(name => {
    switch (name) {

      case "gang-finance":
      case "payments":
      case "company":
        latestGangPayload = null;
        latestGangPayloadAt = 0;

        if (
          typeof adminSectionLoadedAt !== "undefined"
        ) {
          adminSectionLoadedAt.delete(
            "admin-section-payments"
          );
        }
        break;

      case "admin":
        adminWarmLoadedAt = 0;

        if (
          typeof adminSectionLoadedAt !== "undefined"
        ) {
          adminSectionLoadedAt.clear();
        }
        break;

      case "admin-company":
        if (
          typeof adminSectionLoadedAt !== "undefined"
        ) {
          adminSectionLoadedAt.delete(
            "admin-section-payments"
          );
        }
        break;

      case "admin-submissions":
        if (
          typeof adminSectionLoadedAt !== "undefined"
        ) {
          adminSectionLoadedAt.delete(
            "admin-section-submissions"
          );
        }
        break;

      case "admin-reservations":
        if (
          typeof adminSectionLoadedAt !== "undefined"
        ) {
          adminSectionLoadedAt.delete(
            "admin-section-reservations"
          );
        }
        break;

      case "builds":
        buildListsLoaded = false;
        buildListsFetchedAt = 0;

        if (
          typeof adminSectionLoadedAt !== "undefined"
        ) {
          adminSectionLoadedAt.delete(
            "admin-section-builds"
          );
        }
        break;

      case "distillery":
        distilleryDataLoaded = false;
        approvedRecipesFetchedAt = 0;
        break;

      case "garden":
        gardenDataLoaded = false;
        gardenDataFetchedAt = 0;
        break;

      case "account":
        cachedAccountStatus = null;
        cachedAccountStatusAt = 0;
        cachedAccountStatusToken = "";
        accountStatusInFlight = null;

        accountAdminPlayersCache = null;
        accountAdminPlayersCacheAt = 0;
        accountAdminPlayersCacheToken = "";
        accountAdminPlayersInFlight = null;
        break;

      case "admin-accounts":
        accountAdminPlayersCache = null;
        accountAdminPlayersCacheAt = 0;
        accountAdminPlayersCacheToken = "";
        accountAdminPlayersInFlight = null;

        if (
          typeof adminSectionLoadedAt !== "undefined"
        ) {
          adminSectionLoadedAt.delete(
            "admin-section-salary-access"
          );
          adminSectionLoadedAt.delete(
            "admin-section-players"
          );
        }
        break;

      case "all":
        latestGangPayload = null;
        latestGangPayloadAt = 0;
        adminWarmLoadedAt = 0;
        distilleryDataLoaded = false;
        approvedRecipesFetchedAt = 0;
        gardenDataLoaded = false;
        gardenDataFetchedAt = 0;
        buildListsLoaded = false;
        buildListsFetchedAt = 0;

        if (
          typeof adminSectionLoadedAt !== "undefined"
        ) {
          adminSectionLoadedAt.clear();
        }

        cachedAccountStatus = null;
        cachedAccountStatusAt = 0;
        cachedAccountStatusToken = "";
        accountStatusInFlight = null;

        accountAdminPlayersCache = null;
        accountAdminPlayersCacheAt = 0;
        accountAdminPlayersCacheToken = "";
        accountAdminPlayersInFlight = null;
        break;
    }
  });
}




// v20.11 — jeden wspólny preload Admina.
// Kliknięcie panelu podczas prefetchu nie uruchamia drugiego kompletu requestów.
let adminWarmPromise = null;
let adminWarmLoadedAt = 0;
let adminWarmSilent = false;

function adminToken() {
  return playerAccountSessionToken() || localStorage.getItem(ADMIN_TOKEN_KEY) || "";
}


function setAdminToken(token) {

  if (token) {
    localStorage.setItem(
      ADMIN_TOKEN_KEY,
      token
    );
  } else {
    localStorage.removeItem(
      ADMIN_TOKEN_KEY
    );
  }
}


function showAdminLogin(message="") {

  el("admin-login").hidden = false;
  el("admin-content").hidden = true;

  el("admin-login-status").textContent =
    message;
}


function setActionLoading(button,statusEl,text="Zapisywanie...") {
  if (button) {
    button.disabled = true;
    button.dataset.originalText =
      button.dataset.originalText ||
      button.innerHTML;
    button.innerHTML =
      `<span class="loading-spinner" aria-hidden="true"></span> ${escapeHtml(text)}`;
  }

  if (statusEl) {
    statusEl.innerHTML =
      `<span class="loading-inline">
        <span class="loading-spinner" aria-hidden="true"></span>
        ${escapeHtml(text)}
      </span>`;
  }
}

function clearActionLoading(button) {
  if (!button) return;

  button.disabled = false;

  if (button.dataset.originalText) {
    button.innerHTML =
      button.dataset.originalText;
    delete button.dataset.originalText;
  }
}

let criticalOperationDepth = 0;

function criticalOperationEnsureOverlay() {
  let overlay = document.getElementById("critical-operation-overlay");

  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "critical-operation-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="critical-operation-card" role="status" aria-live="polite">
        <div class="critical-operation-hourglass">⌛</div>
        <strong id="critical-operation-title">Zapisywanie zmian…</strong>
        <div id="critical-operation-text">Poczekaj na zakończenie operacji.</div>
      </div>
    `;
    document.body.appendChild(overlay);
  }

  return overlay;
}

function criticalOperationStart(title,text="Nie zamykaj strony i nie klikaj ponownie.") {
  criticalOperationDepth++;
  const overlay = criticalOperationEnsureOverlay();
  const titleEl = overlay.querySelector("#critical-operation-title");
  const textEl = overlay.querySelector("#critical-operation-text");

  if (titleEl) titleEl.textContent = title || "Zapisywanie zmian…";
  if (textEl) textEl.textContent = text;

  overlay.hidden = false;
  document.documentElement.classList.add("critical-operation-active");
}

function criticalOperationFinish() {
  criticalOperationDepth = Math.max(0,criticalOperationDepth-1);
  if (criticalOperationDepth > 0) return;

  const overlay = document.getElementById("critical-operation-overlay");
  if (overlay) overlay.hidden = true;
  document.documentElement.classList.remove("critical-operation-active");
}

async function confirmedAdminMutationPost(
  action,
  body,
  options={}
) {
  const requestId =
    String(
      options.requestId ||
      body.requestId ||
      body.nonce ||
      makeRecipeNonce()
    ).trim();

  const nick=String(body.nick||"").trim();
  const encodedNick=encodeURIComponent(nick);
  if (action === "accountAdminSetPermission") {
    return cloudflareApi(`/admin/accounts/${encodedNick}/permission`,{
      method:"POST",token:await cloudflareEnsureSession(),body:{requestId,permission:"admin",enabled:Boolean(body.enabled)}
    });
  }
  if (action === "accountAdminSetOfficer") {
    return cloudflareApi(`/admin/accounts/${encodedNick}/permission`,{
      method:"POST",token:await cloudflareEnsureSession(),body:{requestId,permission:"officer",enabled:Boolean(body.enabled)}
    });
  }
  if (action === "accountAdminLogoutAll") {
    return cloudflareApi(`/admin/accounts/${encodedNick}/logout-all`,{
      method:"POST",token:await cloudflareEnsureSession(),body:{requestId}
    });
  }
  if (action === "adminAddPlayer") {
    return cloudflareApi("/admin/roster",{
      method:"POST",token:await cloudflareEnsureSession(),body:{requestId,nick}
    });
  }
  if (action === "adminDeletePlayer") {
    return cloudflareApi(`/admin/roster/${encodedNick}/delete`,{
      method:"POST",token:await cloudflareEnsureSession(),body:{requestId,confirmationNick:body.confirmationNick}
    });
  }
  throw new Error("Ta operacja administratora nie jest obsługiwana.");
}


const ADMIN_CRITICAL_ACTIONS = {
  adminSaveGoal:"🎯 Zapisuję cel…",
  adminDeleteGoal:"🗑 Usuwam cel…",
  adminAddAnnouncement:"📢 Dodaję ogłoszenie…",
  adminDeleteAnnouncement:"🗑 Usuwam ogłoszenie…",
  adminSetAnnouncementImportant:"📌 Aktualizuję ogłoszenie…",
  adminCreateGangPoll:"📊 Tworzę ankietę…",
  adminSetGangPollStatus:"📊 Aktualizuję ankietę…",
  adminDeleteGangPoll:"🗑 Usuwam ankietę…",
  adminSetModuleAccess:"🔐 Zmieniam dostęp do modułu…",
  adminDeleteBuild:"🗑 Usuwam publiczny build…",
  adminClearReservation:"🧹 Zwalniam rezerwację…",
  adminClearAllReservations:"🧹 Czyszczę rezerwacje…",
  adminGenerateSalaryClaimCode:"🔑 Generuję kod aktywacyjny…",
  adminSetCompanyIncome:"💰 Aktualizuję dochód Spółki…",
  adminSetPlayerSalaryWaiver:"💚 Aktualizuję zrzeczenie pensji…",
  adminActivateCompanySalaryPlan:"💰 Aktywuję plan pensji…",
  adminRenamePlayer:"✏️ Zmieniam nick gracza…",
  adminRevokePlayerIdentity:"🚫 Unieważniam tożsamość gracza…"
};

async function adminPostAction(action, data={}) {
  const token = adminToken();

  if (!token) {
    showAdminLogin();
    throw new Error("Brak sesji administratora.");
  }

  // adminPostAction służy wyłącznie do zapisów. Każdy taki zapis dostaje
  // blocking overlay oraz własny requestId potwierdzany przez backend.
  const criticalTitle =
    ADMIN_CRITICAL_ACTIONS[action] ||
    "💾 Zapisuję zmianę…";

  criticalOperationStart(
    criticalTitle,
    "Zapisuję zmianę. Poczekaj na potwierdzenie dokładnie tej operacji."
  );

  try {
    const gangContentRoutes={
      adminSaveGoal:["/admin/gang-goal",data],
      adminDeleteGoal:["/admin/gang-goal/delete",data],
      adminAddAnnouncement:["/admin/announcements",data],
      adminDeleteAnnouncement:[`/admin/announcements/${encodeURIComponent(data.id||"")}/delete`,data],
      adminSetAnnouncementImportant:[`/admin/announcements/${encodeURIComponent(data.id||"")}/important`,data],
      adminCreateGangPoll:["/admin/polls",data],
      adminSetGangPollStatus:[`/admin/polls/${encodeURIComponent(data.pollId||"")}/status`,data],
      adminDeleteGangPoll:[`/admin/polls/${encodeURIComponent(data.pollId||"")}/delete`,data]
    };
    const distilleryRoutes={
      adminClearReservation:[`/admin/distillery/reservations/${encodeURIComponent(data.recipeKey||"")}/clear`,data],
      adminClearAllReservations:["/admin/distillery/reservations/*/clear",data]
    };
    const financeRoutes={
      adminSetCompanyIncome:["/admin/company/income",{income:Number(data.income)}],
      adminSetCompanyAiDumpRate:["/admin/company/ai-dump-rate",{pointValue:Number(data.pointValue)}],
      adminSetPaymentsDailyMinimum:["/admin/payments/daily-minimum",{amount:Number(data.amount)}],
      adminSetAiDumpDailyMinimum:["/admin/ai-dump/daily-minimum",{amount:Number(data.amount)}],
      adminSetCompanyMinimumContribution:["/admin/company/minimum-contribution",{amount:Number(data.amount)}],
      adminSetPlayerSalaryWaiver:["/admin/company/salary-waiver",{nick:String(data.nick||""),waived:Boolean(data.waived)}],
      adminActivateCompanySalaryPlan:["/admin/company/activate-plan",{}]
    };
    const accessRoutes={
      adminSetModuleAccess:["/admin/module-access-policy",data]
    };
    const rosterRoutes={
      adminRenamePlayer:[`/admin/roster/${encodeURIComponent(data.oldNick||"")}/rename`,{newNick:data.newNick}],
      adminGenerateSalaryClaimCode:[`/admin/accounts/${encodeURIComponent(data.nick||"")}/access-code`,{}]
    };
    const cloudRoute=gangContentRoutes[action] || distilleryRoutes[action] ||
      financeRoutes[action] || accessRoutes[action] || rosterRoutes[action];
    if (!cloudRoute) throw new Error("Ta operacja administratora nie jest obsługiwana.");
    const result = await cloudflareApi(cloudRoute[0],{
      method:"POST",token:await cloudflareEnsureSession(),body:{...cloudRoute[1],requestId:makeRecipeNonce()}
    });

    if (gangContentRoutes[action]) {
      gangGoalCache=null;
      gangGoalCacheAt=0;
      gangAnnouncementsCache=null;
      gangAnnouncementsCacheAt=0;
      invalidateGangPollsCache();
    }

    // Dashboard jest odświeżany dopiero po potwierdzeniu requestId.
    // Jego chwilowy błąd nie unieważnia już potwierdzonego zapisu.
    try {
      const dashboard = await loadAdminDashboardStatus();

      if (dashboard && dashboard.ok) {
        applyAdminDashboardStatus(dashboard);
      }
    } catch (err) {
      console.warn(
        "[MenelWars Tools] Zapis Admin potwierdzony, ale dashboard nie odświeżył się:",
        err
      );
    }

    return result;
  } finally {
    criticalOperationFinish();
  }
}

function adminRecipeLabel(item) {
  return [
    item.baza,
    item.drozdze,
    item.woda,
    `P${Number(item.program) || 0}`
  ].filter(Boolean).join(" · ");
}

function refreshAdminAccountCodeStatus() {
  const select =
    el("admin-salary-player");

  const box =
    el("admin-identity-device-count");

  if (!select || !box) return;

  const option =
    select.options[
      select.selectedIndex
    ];

  if (!option) {
    box.textContent =
      "Konto: — · Aktywne sesje: 0";
    return;
  }

  const active =
    option.dataset.accountActive === "1";

  const sessions =
    Number(
      option.dataset.accountSessions
    ) || 0;

  box.textContent =
    `Konto: ${active ? "aktywne" : "nieaktywne"} · Aktywne sesje: ${sessions}`;
}


async function refreshAdminIdentityStatus() {
  // Alias pozostawiony dla zgodności starszych wywołań.
  refreshAdminAccountCodeStatus();
}

async function loadAdminPolls() {
  const box =
    el("admin-polls-list");

  if (!box) return;

  try {
    const payload =
      await fetchGangPollsPayload();

    const polls =
      Array.isArray(
        payload &&
        payload.polls
      )
        ? payload.polls
        : [];

    box.innerHTML =
      polls.length
        ? polls.map(poll => `
            <div class="poll-admin-card">
              <b>${escapeHtml(poll.title)}</b>

              <div class="muted">
                ${escapeHtml(poll.question)}
                · ${poll.totalVotes || 0} gł.
                · ${poll.status === "OPEN" ? "otwarta" : "zamknięta"}
              </div>

              <div class="poll-admin-actions">
                <button
                  type="button"
                  data-admin-poll-toggle="${escapeHtml(poll.id)}"
                  data-next-status="${poll.status === "OPEN" ? "CLOSED" : "OPEN"}">
                  ${poll.status === "OPEN" ? "🔒 Zamknij" : "🔓 Otwórz"}
                </button>

                <button
                  type="button"
                  data-admin-poll-delete="${escapeHtml(poll.id)}">
                  🗑 Usuń
                </button>
              </div>
            </div>
          `).join("")
        : `<div class="muted">Brak ankiet.</div>`;

    box
      .querySelectorAll(
        "[data-admin-poll-toggle]"
      )
      .forEach(button => {
        button.onclick =
          async () => {
            adminLoaderTexts(
              "poll"
            );

            try {
              await adminPostAction(
              "adminSetGangPollStatus",
              {
                pollId:
                  button.dataset.adminPollToggle,
                status:
                  button.dataset.nextStatus
              }
            );

              invalidateGangPollsCache();

              await Promise.allSettled([
                fetchGangPollsPayload({force:true}),
                loadAdminPolls(),
                loadGangPolls()
              ]);

              await runtimeLoaderFinish(
                "✅ Ankieta zaktualizowana"
              );
            } catch (err) {
              await runtimeLoaderFinish(
                "❌ Aktualizacja nieudana"
              );
              throw err;
            }
          };
      });

    box
      .querySelectorAll(
        "[data-admin-poll-delete]"
      )
      .forEach(button => {
        button.onclick =
          async () => {
            if (
              !window.confirm(
                "Usunąć tę ankietę razem z głosami?"
              )
            ) {
              return;
            }

            adminLoaderTexts(
              "poll"
            );

            try {
              await adminPostAction(
              "adminDeleteGangPoll",
              {
                pollId:
                  button.dataset.adminPollDelete
              }
            );

              invalidateGangPollsCache();

              await Promise.allSettled([
                fetchGangPollsPayload({force:true}),
                loadAdminPolls(),
                loadGangPolls()
              ]);

              await runtimeLoaderFinish(
                "✅ Ankieta usunięta"
              );
            } catch (err) {
              await runtimeLoaderFinish(
                "❌ Usuwanie nieudane"
              );
              throw err;
            }
          };
      });

  } catch (err) {
    box.innerHTML =
      `<div class="muted">Nie udało się pobrać ankiet.</div>`;
  }
}


function renderAdminGangTools(payload) {

  // v20.9 — lista graczy do kodów kont jest ładowana
  // przez loadAccountAdminPermissions(), a nie przez latestGangPayload.
  // Dzięki temu wejście bezpośrednio Konto → Admin nie czyści selecta.


  const reservations =
    Array.isArray(payload && payload.reservations)
      ? payload.reservations
      : [];

  const reservationsBox =
    el("admin-reservations-list");

  const reservationsAccordion =
    el("admin-section-reservations");


  if (reservationsBox) {
    reservationsBox.innerHTML =
      reservations.length
        ? reservations.map(item => `
            <div class="reservation-admin-row">
              <div>
                <b>${escapeHtml(item.nick)}</b>
                <div class="muted">
                  ${escapeHtml(adminRecipeLabel(item))}
                  · do ${escapeHtml(
                    new Date(Number(item.expiresAt))
                      .toLocaleTimeString("pl-PL",{hour:"2-digit",minute:"2-digit"})
                  )}
                </div>
              </div>

              <button
                type="button"
                data-clear-reservation="${escapeHtml(item.recipeKey)}">
                🗑 Zwolnij
              </button>
            </div>
          `).join("")
        : `<div class="empty">Brak aktywnych rezerwacji.</div>`;

    reservationsBox
      .querySelectorAll("[data-clear-reservation]")
      .forEach(button => {
        button.onclick = async () => {
          if (!window.confirm("Usunąć tę rezerwację?")) return;

          const status = el("admin-gang-tools-status");

          setActionLoading(
            button,
            status,
            "Zwalnianie rezerwacji..."
          );

          try {
            adminLoaderTexts(
              "reservation"
            );

            await adminPostAction(
              "adminClearReservation",
              {recipeKey:button.dataset.clearReservation}
            );

            status.textContent =
              "✅ Rezerwacja została zwolniona.";

            await loadAdminGangTools();
            await fetchApprovedRecipes({force:true});

            await runtimeLoaderFinish(
              "✅ Rezerwacja zwolniona"
            );
          } catch (err) {
            status.textContent =
              err.message || "Nie udało się usunąć rezerwacji.";

            await runtimeLoaderFinish(
              "❌ Zwalnianie nieudane"
            );
          } finally {
            clearActionLoading(button);
          }
        };
      });
  }

  const goal = payload && payload.goal;

  if (el("admin-goal-title")) {
    el("admin-goal-title").value =
      goal ? String(goal.title || "") : "";
    el("admin-goal-current").value =
      goal ? String(goal.current ?? "") : "";
    el("admin-goal-target").value =
      goal ? String(goal.target ?? "") : "";
    el("admin-goal-unit").value =
      goal ? String(goal.unit || "") : "";
  }

  const announcements =
    Array.isArray(payload && payload.announcements)
      ? payload.announcements
      : [];

  const announcementsBox =
    el("admin-announcements-list");

  if (announcementsBox) {
    announcementsBox.innerHTML =
      announcements.length
        ? announcements.map(item => `
            <div class="announcement-card ${item.important ? "important" : ""}">
              <div class="announcement-meta">
                <span>${item.important ? "📌 Ważne" : "📢 Ogłoszenie"}</span>
                <span>${escapeHtml(gangAnnouncementDate(item.createdAt))}</span>
              </div>

              <div style="white-space:pre-wrap;margin-bottom:8px">
                ${escapeHtml(item.text)}
              </div>

              <div class="admin-actions-row">
                <button
                  type="button"
                  data-delete-announcement="${escapeHtml(item.id)}">
                  🗑 Usuń
                </button>
              </div>
            </div>
          `).join("")
        : `<div class="empty">Brak ogłoszeń.</div>`;

    announcementsBox
      .querySelectorAll("[data-delete-announcement]")
      .forEach(button => {
        button.onclick = async () => {
          if (!window.confirm("Usunąć to ogłoszenie?")) return;

          button.disabled = true;

          try {
            adminLoaderTexts(
              "announcement"
            );

            await adminPostAction(
              "adminDeleteAnnouncement",
              {id:button.dataset.deleteAnnouncement}
            );
            await Promise.allSettled([
              loadAdminGangTools(),
              loadPayments({background:true})
            ]);

            await runtimeLoaderFinish(
              "✅ Ogłoszenie usunięte"
            );
          } catch (err) {
            el("admin-gang-tools-status").textContent =
              err.message || "Nie udało się usunąć ogłoszenia.";

            await runtimeLoaderFinish(
              "❌ Usuwanie nieudane"
            );
          }
        };
      });
  }
}

async function loadAdminGangTools() {
  const token = adminToken();

  if (!token) return;

  const status = el("admin-gang-tools-status");

  try {
    const payload = {ok:true,reservations:[],goal:null,announcements:[]};

    if (!payload || !payload.ok) {
      throw new Error(
        payload && payload.error
          ? payload.error
          : "Nie udało się pobrać narzędzi gangu."
      );
    }

    const gangContentPayload=await cloudflareApi("/admin/gang-content",{
      token:await cloudflareEnsureSession()
    });
    const distilleryPayload=await cloudflareApi("/admin/distillery",{
      token:await cloudflareEnsureSession()
    });
    renderAdminGangTools(gangContentPayload ? {
      ...payload,
      goal:gangContentPayload.goal,
      announcements:gangContentPayload.announcements,
      reservations:distilleryPayload ? distilleryPayload.reservations : payload.reservations
    } : distilleryPayload ? {...payload,reservations:distilleryPayload.reservations} : payload);
    loadAdminPolls();

    if (status) status.textContent = "";

  } catch (err) {
    if (status) {
      status.textContent =
        err && err.message
          ? err.message
          : "Nie udało się pobrać narzędzi gangu.";
    }
  }
}


async function loadAdminModuleAccess() {
  const box =
    el("admin-module-access-list");

  const status =
    el("admin-module-access-status");

  if (!box) return;

  try {
    const policy =
      await fetchModuleAccessPolicy({
        force:true
      });

    const rows = [
      [
        "distillery",
        "⚗ Destylarnia",
        "Receptury, badania i rezerwacje."
      ],
      [
        "garden",
        "🌱 Ogród",
        "Uprawy, pomiary czasu i rezerwacje ustawień."
      ],
      [
        "builds",
        "⚔️ PVP",
        "Kreator i publiczne buildy PvP."
      ],
      [
        "map",
        "🗺 Mapa",
        "Ściąga mapy gry."
      ],
      ["market","📈 Giełda","Ceny rynku i historia dostępności."]
    ];

    box.innerHTML =
      rows.map(
        ([key,label,description]) => `
          <div class="module-access-row">
            <div class="module-access-meta">
              <strong>${label}</strong>
              <span class="muted">${description}</span>
            </div>

            <label
              class="module-access-switch"
              title="Wymagaj zalogowanego Konta">
              <input
                type="checkbox"
                data-module-access="${key}"
                ${policy && policy[key] ? "checked" : ""}
              >
              <span class="module-access-slider"></span>
            </label>
          </div>
        `
      ).join("");

    box
      .querySelectorAll(
        "[data-module-access]"
      )
      .forEach(input => {
        input.addEventListener(
          "change",
          async () => {
            const moduleName =
              input.dataset.moduleAccess;

            const nextValue =
              Boolean(input.checked);

            input.disabled = true;

            if (status) {
              status.textContent =
                "Zapisywanie ustawienia...";
            }

            try {
              await adminPostAction(
                "adminSetModuleAccess",
                {
                  module:moduleName,
                  requiresAccount:
                    nextValue
                }
              );

              moduleAccessPolicyCache = {
                ...moduleAccessPolicyCache,
                [moduleName]:nextValue
              };

              moduleAccessPolicyAt =
                Date.now();

              if (status) {
                status.textContent =
                  nextValue
                    ? `✅ ${MODULE_ACCESS_LABELS[moduleName]} wymaga teraz Konta.`
                    : `✅ ${MODULE_ACCESS_LABELS[moduleName]} jest dostępna bez Konta.`;
              }

            } catch (err) {
              input.checked =
                !nextValue;

              if (status) {
                status.textContent =
                  err && err.message
                    ? err.message
                    : "Nie udało się zapisać ustawienia.";
              }
            } finally {
              input.disabled = false;
            }
          }
        );
      });

  } catch (err) {
    box.innerHTML =
      `<div class="muted">Nie udało się pobrać ustawień dostępu.</div>`;

    if (status) {
      status.textContent =
        err && err.message
          ? err.message
          : "";
    }
  }
}


async function loadAdminBuilds() {
  const token = adminToken();
  const box = el("admin-builds-list");
  const count = el("admin-builds-count");
  const status = el("admin-builds-status");

  if (!box) return;

  if (status) status.textContent = "Pobieranie publicznych buildów...";

  try {
    const payload = await cloudflareApi("/admin/builds",{
      token:await cloudflareEnsureSession()
    });

    if (!payload || !payload.ok) {
      throw new Error(
        payload && payload.error
          ? payload.error
          : "Nie udało się pobrać buildów."
      );
    }

    const builds =
      Array.isArray(payload.builds)
        ? payload.builds
        : [];

    if (count) {
      count.textContent =
        `Publiczne buildy: ${builds.length}`;
    }

    box.innerHTML =
      builds.length
        ? builds.map(item => `
            <div class="admin-build-row" data-admin-build-row="${escapeHtml(item.id)}">
              <div class="admin-build-row-main">
                <div>
                  <b>${escapeHtml(item.name || "Bez nazwy")}</b>
                  <div class="muted">
                    Autor: ${escapeHtml(item.authorNick || item.ownerNick || "—")}
                    · poziom ${Number(item.level) || 1}
                  </div>
                </div>

                <button
                  type="button"
                  class="danger-soft"
                  data-admin-delete-build="${escapeHtml(item.id)}"
                  data-admin-build-name="${escapeHtml(item.name || "Bez nazwy")}"
                  data-admin-build-author="${escapeHtml(item.authorNick || item.ownerNick || "—")}">
                  🗑 Usuń
                </button>
              </div>
            </div>
          `).join("")
        : `<div class="empty">Brak publicznych buildów.</div>`;

    box
      .querySelectorAll("[data-admin-delete-build]")
      .forEach(button => {
        button.onclick = async () => {
          const id =
            button.dataset.adminDeleteBuild;

          const name =
            button.dataset.adminBuildName || "Bez nazwy";

          const author =
            button.dataset.adminBuildAuthor || "—";

          if (
            !window.confirm(
              `Usunąć publiczny build "${name}" autora ${author}?\n\nTa operacja jest trwała.`
            )
          ) {
            return;
          }

          setActionLoading(
            button,
            status,
            "Usuwanie buildu..."
          );

          try {
            await cloudflareApi(`/admin/builds/${encodeURIComponent(id)}/delete`,{
              method:"POST",
              token:await cloudflareEnsureSession(),
              body:{requestId:makeRecipeNonce()}
            });

            if (status) {
              status.textContent =
                `✅ Usunięto build "${name}".`;
            }

            // Czyścimy lokalny cache listy buildów, żeby publiczna karta
            // po kolejnym wejściu nie pokazała usuniętego wpisu.
            invalidateAppCache("builds");

            await Promise.allSettled([
              loadAdminBuilds(),
              fetchBuildLists(true)
            ]);
          } catch (err) {
            if (status) {
              status.textContent =
                "❌ " +
                (
                  err && err.message
                    ? err.message
                    : "Nie udało się usunąć buildu."
                );
            }
          } finally {
            clearActionLoading(button);
          }
        };
      });

    if (status && !status.textContent.startsWith("✅")) {
      status.textContent = "";
    }

  } catch (err) {
    if (status) {
      status.textContent =
        "❌ " +
        (
          err && err.message
            ? err.message
            : "Nie udało się pobrać buildów."
        );
    }
  }
}


let adminDashboardStatusInFlight = null;
let adminModuleAttentionGlobal={pendingSubmissions:0,companyChanges:0};

// v20.73 — cache sekcji Admina z TTL.
// Sekcja pokazuje od razu ostatnio wyrenderowane dane,
// a po 10 minutach odświeża je po cichu w tle.
const ADMIN_SECTION_TTL_MS = 10 * 60 * 1000;
const adminSectionLoadedAt = new Map();

function closeAllAdminSections() {
  document
    .querySelectorAll("#admin-content details.admin-accordion")
    .forEach(details => {
      details.open = false;
    });
}

function setAdminSectionBadge(sectionId,count,label="") {
  const details = el(sectionId);
  const summary = details && details.querySelector(":scope > summary");
  if (!summary) return;

  let badge = summary.querySelector(".admin-attention-badge");

  if (!badge) {
    badge = document.createElement("span");
    badge.className = "admin-attention-badge";
    const chevron = summary.querySelector(".accordion-chevron");
    if (chevron) summary.insertBefore(badge,chevron);
    else summary.appendChild(badge);
  }

  const number = Math.max(0,Number(count) || 0);
  badge.hidden = number <= 0;
  badge.textContent = number > 0 ? (label || String(number)) : "";
}

function setAdminGlobalBadge(count) {
  const button = el("account-admin-open");
  if (!button) return;

  let badge = button.querySelector(".admin-global-badge");
  if (!badge) {
    badge = document.createElement("span");
    badge.className = "admin-global-badge";
    button.appendChild(badge);
  }

  const number = Math.max(0,Number(count) || 0);
  badge.hidden = number <= 0;
  badge.textContent = number > 0 ? String(number) : "";
}

function applyAdminDashboardStatus(payload) {
  const pending = Math.max(0,Number(payload && payload.pendingSubmissions) || 0);
  const rawCompany = Object.prototype.hasOwnProperty.call(payload||{},"companyChanges")
    ? Math.max(0,Number(payload.companyChanges)||0)
    : Math.max(0,Number(adminModuleAttentionGlobal.companyChanges)||0);
  const company = experimentalUiAllowed() ? rawCompany : 0;
  const rawTotal = Math.max(0,Number(payload && payload.totalAttention) || pending + rawCompany);
  const total = Math.max(0,rawTotal-rawCompany+company);

  adminModuleAttentionGlobal={pendingSubmissions:pending,companyChanges:rawCompany};
  setAdminSectionBadge("admin-section-submissions",pending);
  setAdminSectionBadge("admin-section-payments",company);
  setAdminGlobalBadge(Math.max(0,total-pending-company));
  experimentalUiRefreshAttention();

  const count = el("admin-submissions-count");
  if (count) {
    count.textContent = total
      ? `Wymaga uwagi: ${total}`
      : "Brak rzeczy wymagających uwagi";
  }
}

async function loadAdminDashboardStatus() {
  if (adminDashboardStatusInFlight) return adminDashboardStatusInFlight;

  const token = adminToken();
  const sessionToken = playerAccountSessionToken();
  const sessionEpoch = playerAccountSessionEpoch;
  if (!token) return null;

  const requestPromise = (async () => {
    let payload = {ok:true,pendingSubmissions:0,totalAttention:0};
    const distillery=await cloudflareApi("/admin/distillery",{
      token:await cloudflareEnsureSession()
    });
    const previousPending=Math.max(0,Number(payload&&payload.pendingSubmissions)||0);
    const pendingSubmissions=Math.max(0,Number(distillery&&distillery.count)||0);
    payload={...payload,pendingSubmissions,totalAttention:Math.max(0,Number(payload&&payload.totalAttention)||0)-previousPending+pendingSubmissions};
    if (!playerAccountSessionIsCurrent(sessionToken,sessionEpoch) || adminToken() !== token) {
      return null;
    }
    if (!payload || !payload.ok) {
      throw new Error(payload && payload.error ? payload.error : "Nie udało się pobrać statusu Admina.");
    }
    applyAdminDashboardStatus(payload);
    return payload;
  })();

  adminDashboardStatusInFlight = requestPromise;

  try { return await requestPromise; }
  finally {
    if (adminDashboardStatusInFlight === requestPromise) {
      adminDashboardStatusInFlight = null;
    }
  }
}

function adminLastActivityLabel(value) {
  const time=Number(value);
  if(!Number.isFinite(time)||time<=0)return "Nigdy";
  const today=new Date();today.setHours(0,0,0,0);
  const activity=new Date(time);activity.setHours(0,0,0,0);
  const days=Math.max(0,Math.round((today-activity)/86400000));
  if(days===0)return "Dziś";
  if(days===1)return "Wczoraj";
  if(days<=30)return `${days} dni temu`;
  return `Ponad 30 dni temu (${activity.toLocaleDateString("pl-PL")})`;
}

async function loadAdminSection(
  sectionId,
  force=false,
  options={}
) {
  const background =
    Boolean(options.background);

  const loadedAt =
    Number(
      adminSectionLoadedAt.get(sectionId)
    ) || 0;

  const age =
    loadedAt
      ? Date.now() - loadedAt
      : Infinity;

  // Świeże dane: niczego nie pobieramy ponownie.
  if (
    !force &&
    loadedAt &&
    age < ADMIN_SECTION_TTL_MS
  ) {
    return;
  }

  const load = async () => {
    if (sectionId === "admin-section-module-access") {
      await loadAdminModuleAccess();

    } else if (sectionId === "admin-section-submissions") {
      await loadAdminSubmissions();

    } else if (sectionId === "admin-section-reservations") {
      await loadAdminGangTools();

    } else if (sectionId === "admin-section-builds") {
      await loadAdminBuilds();

    } else if (sectionId === "admin-section-payments") {
      await loadAdminPaymentsStatus();

    } else if (
      sectionId === "admin-section-goal" ||
      sectionId === "admin-section-announcements"
    ) {
      await loadAdminGangTools();

    } else if (sectionId === "admin-section-polls") {
      await loadAdminPolls();

    } else if (sectionId === "admin-section-salary-access") {
      await loadAccountAdminPermissions();

    } else if (sectionId === "admin-section-players") {
      await Promise.allSettled([
        loadAdminPlayers(),
        loadAccountAdminPermissions()
      ]);
    }

    adminSectionLoadedAt.set(
      sectionId,
      Date.now()
    );
  };

  // Jeśli sekcja była już kiedyś pobrana i TTL minął,
  // zostawiamy starą zawartość na ekranie i odświeżamy ją w tle.
  if (
    !force &&
    loadedAt &&
    age >= ADMIN_SECTION_TTL_MS
  ) {
    load().catch(err => {
      console.warn(
        `[MenelWars Tools] Nie udało się odświeżyć sekcji Admina ${sectionId}:`,
        err
      );
    });

    return;
  }

  // Pierwsze otwarcie albo ręczny force refresh.
  if (background) {
    load().catch(err => {
      console.warn(
        `[MenelWars Tools] Nie udało się załadować sekcji Admina ${sectionId}:`,
        err
      );
    });
    return;
  }

  await load();
}

function setupAdminAccordionLazyLoad() {
  document
    .querySelectorAll("details.admin-accordion")
    .forEach(details => {
      if (details.dataset.lazyBound === "1") return;
      details.dataset.lazyBound = "1";

      details.addEventListener("toggle",async () => {
        if (!details.open) return;

        try {
          await loadAdminSection(
            details.id
          );
        } catch (err) {
          const status = el("admin-status");

          if (status) {
            status.textContent =
              err && err.message
                ? err.message
                : "Nie udało się pobrać sekcji.";
          }
        }
      });
    });
}

function showAdminContent() {
  el("admin-login").hidden = true;
  el("admin-content").hidden = false;

  el("admin-status").textContent = "";

  closeAllAdminSections();
  setupAdminAccordionLazyLoad();

  // Na wejściu pobieramy tylko lekkie statusy i uprawnienia konta.
  Promise.allSettled([
    loadAdminDashboardStatus(),
    loadAccountAdminPermissions()
  ]);
}

async function checkAdminAccess() {

  const token = adminToken();

  if (!token) {
    showAdminLogin();
    return;
  }

  el("admin-login").hidden = true;
  el("admin-content").hidden = false;

  el("admin-status").textContent =
    "Sprawdzanie dostępu...";

  try {

    const result = await cloudflareApi("/auth/account",{
      token:await cloudflareEnsureSession()
    });

    if (
      !result ||
      !result.ok
    ) {

      setAdminToken("");

      showAdminLogin(
        "Sesja administratora wygasła. Zaloguj się ponownie."
      );

      return;
    }

    showAdminContent();

  } catch (err) {

    el("admin-status").textContent =
      err && err.message
        ? err.message
        : "Nie udało się sprawdzić dostępu.";
  }
}


function adminSubmissionCard(item) {

  const notes =
    item.uwagi
      ? `
          <div
            class="muted"
            style="margin-top:5px">
            💬 ${escapeHtml(item.uwagi)}
          </div>
        `
      : "";

  const duplicateInfo = item.duplicate
    ? `<div style="margin-top:6px;padding:6px;border-radius:6px;background:#f4efe5">
         ♻️ Identyczny wynik jest już zatwierdzony (${formatSaldo(item.knownLiters)} l).
       </div>`
    : "";

  const correctionInfo = item.correction
    ? `<div style="margin-top:6px;padding:6px;border-radius:6px;background:#fff3d6">
         ⚠️ Znany wynik: <b>${formatSaldo(item.knownLiters)} l</b> · nowe zgłoszenie: <b>${formatSaldo(item.litry)} l</b>.
       </div>`
    : "";

  const distilleryModel =
    distilleryBuildExperimentalModel(compute().recipes);
  const anomalyPrediction =
    distilleryPredict({
      baza:item.baza,
      drozdze:item.drozdze,
      woda:item.woda,
      program:item.program
    },distilleryModel);
  const anomalyDelta = anomalyPrediction
    ? Math.abs(Number(item.litry)-anomalyPrediction.estimate)
    : 0;
  const anomalyThreshold = anomalyPrediction
    ? Math.max(0.15,3*anomalyPrediction.rmse,0.20*anomalyPrediction.estimate)
    : Infinity;
  const anomalyInfo = anomalyPrediction && anomalyDelta > anomalyThreshold
    ? `<div class="admin-model-anomaly">
         🧪 <b>Nietypowy wynik względem modelu:</b> estymacja ~${formatSaldo(anomalyPrediction.estimate)} l, różnica ${formatSaldo(anomalyDelta)} l.
         <small>To tylko ostrzeżenie jakości danych — nie odrzuca zgłoszenia automatycznie.</small>
       </div>`
    : "";

  const approveAction = item.duplicate
    ? "DUPLIKAT"
    : "ZATWIERDZONE";

  const approveLabel = item.duplicate
    ? "♻️ Oznacz duplikat"
    : item.correction
      ? "✅ Zatwierdź korektę"
      : "✅ Zatwierdź";

  return `
    <div
      data-submission-row="${escapeHtml(item.row)}"
      style="
        border:1px solid #d8c7aa;
        border-radius:8px;
        background:#fffdf8;
        padding:9px 10px;
        margin-bottom:6px;
      "
    >

      <div style="
        display:flex;
        justify-content:space-between;
        gap:8px;
        align-items:center;
      ">

        <strong>
          ${escapeHtml(item.nick)}
        </strong>

        <strong>
          ${formatSaldo(item.litry)} l
        </strong>

      </div>

      <div
        style="
          font-size:13px;
          margin-top:4px;
        "
      >
        ${escapeHtml(displayName(item.baza))}
        ·
        ${escapeHtml(displayName(item.drozdze))}
        ·
        ${escapeHtml(displayName(item.woda))}
        ·
        P${item.program}
      </div>

      <div
        class="muted"
        style="margin-top:3px">
        ${escapeHtml(item.date)}
      </div>

      ${notes}
      ${duplicateInfo}
      ${correctionInfo}
      ${anomalyInfo}

      <div style="
        display:flex;
        gap:8px;
        margin-top:9px;
      ">

        <button
          type="button"
          data-admin-action="${approveAction}"
          data-correction="${item.correction ? "1" : "0"}"
          data-row="${escapeHtml(item.row)}"
          style="
            flex:1;
            background:#eaf6ea;
            border-color:#9fc79f;
          ">
          ${approveLabel}
        </button>

        <button
          type="button"
          data-admin-action="ODRZUCONE"
          data-row="${escapeHtml(item.row)}"
          style="
            flex:1;
            background:#fff0f0;
            border-color:#d9aaaa;
          ">
          ❌ Odrzuć
        </button>

      </div>

    </div>
  `;
}

async function setAdminSubmissionStatus(
  row,
  newStatus,
  button,
  correction=false
) {

  const token =
    adminToken();

  if (!token) {
    showAdminLogin();
    return;
  }


  const isApprove =
    newStatus === "ZATWIERDZONE";

  const isDuplicate =
    newStatus === "DUPLIKAT";


  const confirmed =
    window.confirm(
      isDuplicate
        ? "Oznaczyć to zgłoszenie jako duplikat?"
        : isApprove
          ? (
              correction
                ? "Zatwierdzić ten wynik jako korektę istniejącej receptury?"
                : "Zatwierdzić tę recepturę?"
            )
          : "Odrzucić tę recepturę?"
    );

  if (!confirmed) {
    return;
  }


  const card =
    button.closest(
      "[data-submission-row]"
    );


  const buttons =
    card
      ? card.querySelectorAll("button")
      : [];


  buttons.forEach(
    btn => btn.disabled = true
  );


  const loadingText =
    isDuplicate
      ? "♻️ Oznaczam duplikat..."
      : isApprove
        ? (
            correction
              ? "✅ Zatwierdzam korektę receptury..."
              : "✅ Zatwierdzam recepturę..."
          )
        : "❌ Odrzucam recepturę...";

  const funnyText =
    isApprove
      ? [
          "🧪 Destylator miesza w papierach, już kończę...",
          "🥫 Recepta zaplątała się między puszkami...",
          "📋 Sprawdzam ostatnią karteczkę z wynikiem...",
          "🍺 Laborant obiecuje, że to już moment..."
        ]
      : isDuplicate
        ? [
            "♻️ Szukam bliźniaka tej recepty w stercie kartek...",
            "🧬 Porównuję składniki jeszcze raz...",
            "🥫 Duplikat schował się za puszką...",
            "🍺 Archiwum twierdzi, że już go widziało..."
          ]
        : [
            "🗑️ Wyrzucam receptę do kosza, kosz stawia opór...",
            "📄 Kartka nie chce się poddać...",
            "🥫 Kosz jest pełen puszek...",
            "🍺 Jeszcze chwila i recepta znika..."
          ];


  el("admin-status").textContent =
    loadingText;

  // Kafelek znika od razu, ale zachowujemy jego lokalną kopię. Dzięki temu
  // nie blokujemy administratora na czas odpowiedzi serwera, a przy
  // błędzie możemy bezpiecznie przywrócić dokładnie tę samą listę.
  const submissionsBeforeMutation = adminSubmissionsCache;
  adminPendingSubmissionRows.add(String(row));
  if (
    submissionsBeforeMutation &&
    Array.isArray(submissionsBeforeMutation.submissions)
  ) {
    const submissionsAfterMutation = submissionsBeforeMutation.submissions.filter(
      item => String(item && item.row) !== String(row)
    );
    adminSubmissionsCache = Object.assign({}, submissionsBeforeMutation, {
      submissions: submissionsAfterMutation,
      count: submissionsAfterMutation.length
    });
    adminSubmissionsCacheAt = Date.now();
    loadAdminSubmissions().catch(()=>{});
  } else if (card) {
    card.remove();
  }

  criticalOperationStart(
    loadingText,
    "Zgłoszenie znika teraz, a potwierdzenie serwera trwa w tle."
  );

  let overlayReleased = false;
  const releaseOverlay = () => {
    if (overlayReleased) return;
    overlayReleased = true;
    criticalOperationFinish();
  };
  const releaseTimer = setTimeout(() => {
    el("admin-status").textContent = "⌛ Potwierdzam zmianę w tle — możesz dalej pracować w panelu.";
    releaseOverlay();
  }, 700);


  try {

    await cloudflareApi(`/admin/distillery/submissions/${encodeURIComponent(row)}/status`,{
      method:"POST",
      token:await cloudflareEnsureSession(),
      body:{requestId:makeRecipeNonce(),status:newStatus,correction:Boolean(correction)}
    });


    // Backend v20.19 robi SpreadsheetApp.flush()
    // przed odpowiedzią, więc nie potrzebujemy już
    // sztucznego dodatkowego oczekiwania 500 ms.
    invalidateAdminSubmissionsCache();
    await loadAdminSubmissions({force:true});


    adminPendingSubmissionRows.delete(String(row));

    // Zatwierdzona receptura ma od razu trafić również do wspólnej bazy
    // widocznej w Destylarni. Nie dotyczy to listy oczekujących w Adminie.
    if (isApprove) {
      await fetchApprovedRecipes({force:true});
    }


    const finalText =
      isDuplicate
        ? "✅ Duplikat oznaczony"
        : isApprove
          ? (
              correction
                ? "✅ Korekta zatwierdzona"
                : "✅ Receptura zatwierdzona"
            )
          : "✅ Receptura odrzucona";

    await runtimeLoaderFinish(
      finalText
    );

    adminWarmLoadedAt =
      Date.now();


  } catch (err) {

    // Serwer nie potwierdził zmiany: pokazujemy zgłoszenie ponownie.
    adminPendingSubmissionRows.delete(String(row));
    if (submissionsBeforeMutation) {
      adminSubmissionsCache = submissionsBeforeMutation;
      adminSubmissionsCacheAt = Date.now();
      await loadAdminSubmissions().catch(()=>{});
    } else {
      await loadAdminSubmissions({force:true}).catch(()=>{});
    }

    el("admin-status").textContent =
      err && err.message
        ? err.message
        : "Nie udało się zmienić statusu.";

    buttons.forEach(
      btn => btn.disabled = false
    );

    await runtimeLoaderFinish(
      "❌ Operacja nieudana"
    );
  } finally {
    clearTimeout(releaseTimer);
    releaseOverlay();
    loadAdminDashboardStatus().catch(()=>{});
  }
}

// Zapotrzebowanie Gangu musi być w głównym zakresie aplikacji. Wcześniejsza
// wersja została omyłkowo wklejona do obsługi zatwierdzania receptur, przez
// co przy starcie setupGangDemand nie istniało i zatrzymywało cały app.js.
let gangDemandLoadInFlightGlobal = null;
let gangDemandCacheGlobal = null;
let gangDemandBlockedIdsGlobal = new Set();
let gangDemandAdminGlobal = false;
let gangDemandCatalogCacheGlobal = null;
let gangDemandSearchFrameGlobal = 0;
let gangDemandFilterGlobal = "active";

function gangDemandCatalogAllGlobal() {
  if (gangDemandCatalogCacheGlobal) return gangDemandCatalogCacheGlobal;
  const raw=Array.isArray(window.MENELWARS_GAME_ITEMS) ? window.MENELWARS_GAME_ITEMS : [];
  gangDemandCatalogCacheGlobal=raw.map(item=>({
    id:Number(item[0]),
    name:String(item[1]||""),
    iconUrl:String(item[2]||""),
    group:String(item[3]||""),
    subtitle:String(item[4]||""),
    searchText:[item[1],item[3],item[4]].map(value=>String(value||"").toLocaleLowerCase("pl")).join("\n")
  })).filter(item=>Number.isFinite(item.id)&&item.name)
    .sort((a,b)=>a.name.localeCompare(b.name,"pl"));
  return gangDemandCatalogCacheGlobal;
}

function gangDemandCatalogGlobal() {
  const catalog=gangDemandCatalogAllGlobal();
  return gangDemandAdminGlobal
    ? catalog
    : catalog.filter(item=>!gangDemandBlockedIdsGlobal.has(item.id));
}

function gangDemandItemGlobal(itemId) {
  return gangDemandCatalogAllGlobal().find(item=>item.id===Number(itemId)) || {id:Number(itemId)||0,name:`Przedmiot #${itemId}`,iconUrl:"",group:"",subtitle:""};
}

function gangDemandIconGlobal(item) {
  return item.iconUrl ? `<img class="gang-demand-item-icon" src="${escapeHtml(item.iconUrl)}" alt="" loading="lazy">` : `<span class="gang-demand-item-icon" aria-hidden="true">📦</span>`;
}

function renderGangDemandChoicesGlobal(query) {
  const box=el("gang-demand-results");
  if (!box) return;
  const needle=String(query||"").trim().toLocaleLowerCase("pl");
  const catalog=gangDemandCatalogGlobal().slice().sort((a,b)=>
    Number(gangDemandBlockedIdsGlobal.has(a.id))-
      Number(gangDemandBlockedIdsGlobal.has(b.id)) ||
    a.name.localeCompare(b.name,"pl")
  );
  const matches=needle ? catalog.filter(item=>item.searchText.includes(needle)) : catalog;
  box.hidden=!matches.length;
  box.innerHTML=matches.length ? `${!needle?'<div class="gang-demand-list-hint">Wybierz z listy lub wpisz nazwę, aby ją zawęzić. Admin widzi wykluczone przedmioty na dole listy.</div>':''}${matches.map(item=>{
    const isBlocked=gangDemandBlockedIdsGlobal.has(item.id);
    const adminAction=gangDemandAdminGlobal
      ? isBlocked
        ? `<button type="button" class="gang-demand-choice-block is-restore" data-gang-demand-unblock-item="${item.id}" title="Przywróć do wyboru" aria-label="Przywróć ${escapeHtml(item.name)} do wyboru">↩️</button>`
        : `<button type="button" class="gang-demand-choice-block" data-gang-demand-block-item="${item.id}" title="Oznacz jako niewymienialny" aria-label="Oznacz ${escapeHtml(item.name)} jako niewymienialny">🚫</button>`
      : "";
    return `<div class="gang-demand-choice-row${isBlocked?" is-blocked":""}"><button type="button" class="gang-demand-choice" data-gang-demand-item="${item.id}"${isBlocked?' disabled aria-disabled="true"':''}>${gangDemandIconGlobal(item)}<span><b>${escapeHtml(item.name)}</b>${item.subtitle?`<small>${escapeHtml(item.subtitle)}</small>`:""}${isBlocked?'<small>🚫 niewymienialny</small>':""}</span><small>${escapeHtml(item.group||"przedmiot")}</small></button>${adminAction}</div>`;
  }).join("")}` : '<div class="gang-demand-list-hint">Brak przedmiotów o takiej nazwie.</div>';
  box.querySelectorAll("[data-gang-demand-item]").forEach(button=>button.addEventListener("click",()=>{
    const item=gangDemandItemGlobal(button.dataset.gangDemandItem);
    el("gang-demand-item-id").value=String(item.id);
    el("gang-demand-search").value=item.name;
    el("gang-demand-search").classList.add("is-selected");
    box.hidden=true; box.innerHTML="";
    renderGangDemandAdminToolsGlobal();
  }));
  box.querySelectorAll("[data-gang-demand-block-item]").forEach(button=>button.addEventListener("click",async event=>{
    event.preventDefault();
    event.stopPropagation();
    button.disabled=true;
    await gangDemandSetTradableGlobal(Number(button.dataset.gangDemandBlockItem),true);
  }));
  box.querySelectorAll("[data-gang-demand-unblock-item]").forEach(button=>button.addEventListener("click",async event=>{
    event.preventDefault();
    event.stopPropagation();
    button.disabled=true;
    await gangDemandSetTradableGlobal(Number(button.dataset.gangDemandUnblockItem),false);
  }));
}

function renderGangDemandAdminToolsGlobal() {
  const host=el("gang-demand-admin-tools");
  if (!host) return;
  host.hidden=!gangDemandAdminGlobal;
  if (!gangDemandAdminGlobal) { host.innerHTML=""; return; }
  const blocked=[...gangDemandBlockedIdsGlobal].map(gangDemandItemGlobal).sort((a,b)=>a.name.localeCompare(b.name,"pl"));
  host.innerHTML=`<details><summary>🛡️ Narzędzia Admina i Oficera</summary><div class="gang-demand-admin-hint"><span>Kliknij czerwone 🚫 przy przedmiocie na liście, aby wyłączyć możliwość dodawania go do zapotrzebowania.</span></div><details><summary>🚫 Niewymienialne przedmioty: ${blocked.length}</summary><div class="gang-demand-blocked-list">${blocked.length?blocked.map(item=>`<button type="button" class="secondary-btn" data-gang-demand-unblock="${item.id}">↩️ ${escapeHtml(item.name)}</button>`).join(""):'<span class="muted">Lista jest jeszcze pusta.</span>'}</div></details></details>`;
  host.querySelectorAll("[data-gang-demand-unblock]").forEach(button=>button.addEventListener("click",()=>gangDemandSetTradableGlobal(Number(button.dataset.gangDemandUnblock),false)));
}

function refreshGangDemandChoicesIfOpenGlobal() {
  const box=el("gang-demand-results");
  if (box && !box.hidden) {
    renderGangDemandChoicesGlobal(el("gang-demand-search")?.value||"");
  }
}

function syncGangDemandAdminFromAccountGlobal(token) {
  if (gangDemandAdminGlobal || !token) return;
  playerAccountStatus({force:false,strict:false})
    .then(account=>{
      if (
        !account ||
        (!account.admin && !account.officer) ||
        playerAccountSessionToken()!==token
      ) return;
      gangDemandAdminGlobal=true;
      renderGangDemandAdminToolsGlobal();
      refreshGangDemandChoicesIfOpenGlobal();
    })
    .catch(()=>{});
}

function renderGangDemandGlobal(payload) {
  const box=el("gang-demand-list");
  if (!box) return;
  const all=Array.isArray(payload&&payload.entries) ? payload.entries : [];
  const entries=all.filter(entry=>gangDemandFilterGlobal==="completed"?entry.completed:gangDemandFilterGlobal==="mine"?!entry.completed&&(entry.isOwner||(entry.offers||[]).some(offer=>offer.isMine&&!offer.withdrawn)):!entry.completed)
    .sort((a,b)=>Number(b.priority==="urgent")-Number(a.priority==="urgent"));
  const groups=new Map();
  for(const entry of entries){const key=String(entry.itemId),list=groups.get(key)||[];list.push(entry);groups.set(key,list);}
  box.innerHTML=groups.size?[...groups.entries()].map(([itemId,requests])=>{
    const item=gangDemandItemGlobal(itemId);
    const total=requests.reduce((sum,entry)=>sum+Math.max(1,Number(entry.amount)||1),0);
    const offered=requests.reduce((sum,entry)=>sum+(entry.offers||[]).filter(offer=>!offer.withdrawn).reduce((part,offer)=>part+Number(offer.amount||0),0),0);
    return `<section class="gang-demand-group"><div class="gang-demand-group-head">${gangDemandIconGlobal(item)}<div class="gang-demand-group-head-main"><strong>${escapeHtml(item.name)}</strong><small>${requests.length} ${requests.length===1?"osoba potrzebuje":"osoby potrzebują"} · łącznie ${total} szt.${!requests.every(entry=>entry.completed)?` · zadeklarowano ${Math.min(total,offered)}`:""}</small></div></div><div class="gang-demand-requests">${requests.map(entry=>{
      const amount=Math.max(1,Number(entry.amount)||1),offers=Array.isArray(entry.offers)?entry.offers:[],activeOffers=offers.filter(offer=>!offer.withdrawn),given=activeOffers.reduce((sum,offer)=>sum+Number(offer.amount||0),0),percent=Math.min(100,Math.round(given/amount*100));
      const blocked=gangDemandBlockedIdsGlobal.has(Number(entry.itemId))?'<span class="gang-demand-card-meta">🚫 Przedmiot oznaczony jako niewymienialny</span>':"";
      const offerButton=!entry.completed&&!entry.isOwner&&given<amount?`<button type="button" class="gang-demand-offer" data-gang-demand-offer="${escapeHtml(entry.id)}" data-demand-remaining="${amount-given}">🤝 Mogę przekazać</button>`:"";
      const closeButton=entry.canClose&&!entry.completed?`<button type="button" class="gang-demand-close" data-gang-demand-close="${escapeHtml(entry.id)}">${entry.isOwner?"✅ Potwierdź odbiór":entry.canDelete?"🗑 Usuń":"✅ Załatwione"}</button>`:"";
      const offerChips=offers.length?`<div class="gang-demand-offers">${offers.map(offer=>`<span class="gang-demand-offer-chip${offer.withdrawn?" withdrawn":""}">${escapeHtml(offer.nick)}: ${Number(offer.amount)||0}${offer.canWithdraw&&!offer.withdrawn?` <button type="button" data-demand-offer-withdraw="${escapeHtml(offer.id)}" title="Wycofaj deklarację">×</button>`:""}</span>`).join("")}</div>`:"";
      const handlerAttention=!entry.completed&&entry.isOwner&&(activeOffers.some(offer=>!offer.isMine)||experimentalUiTest("demandOffer"));
      return `<article id="demand-${escapeHtml(entry.id)}" class="gang-demand-card${entry.priority==="urgent"?" urgent":""}">${handlerAttention?'<span class="experimental-card-attention" aria-label="Ktoś zgłosił posiadanie przedmiotu">!</span>':""}<div class="gang-demand-card-main"><strong>${escapeHtml(entry.nick||"Członek Gangu")} potrzebuje ${amount} szt. ${entry.priority==="urgent"?'<span class="gang-demand-urgent">🔥 Pilne</span>':""}</strong><span class="gang-demand-card-meta">${escapeHtml(gangAnnouncementDate(entry.createdAt))}${entry.completed?" · ✅ Zrealizowane":""}</span>${blocked}${entry.note?`<span class="gang-demand-card-note">${escapeHtml(entry.note)}</span>`:""}${!entry.completed?`<div class="gang-demand-progress" title="Zadeklarowano ${given} z ${amount}"><span style="width:${percent}%"></span></div><span class="gang-demand-card-meta">Zadeklarowano ${Math.min(amount,given)} z ${amount}</span>`:""}${offerChips}</div><div class="gang-demand-actions">${offerButton}${closeButton}</div></article>`;
    }).join("")}</div></section>`;
  }).join(""):'<div class="empty">📦 Brak wpisów w tym widoku.</div>';
  box.querySelectorAll("[data-gang-demand-close]").forEach(button=>button.addEventListener("click",()=>gangDemandCloseGlobal(button.dataset.gangDemandClose,button.textContent.includes("Usuń"))));
  box.querySelectorAll("[data-gang-demand-offer]").forEach(button=>button.addEventListener("click",()=>gangDemandOfferGlobal(button.dataset.gangDemandOffer,Number(button.dataset.demandRemaining)||1)));
  box.querySelectorAll("[data-demand-offer-withdraw]").forEach(button=>button.addEventListener("click",()=>gangDemandOfferWithdrawGlobal(button.dataset.demandOfferWithdraw)));
  experimentalUiRefreshAttention();
}

async function loadGangDemandGlobal(options={}) {
  if (gangDemandLoadInFlightGlobal) return gangDemandLoadInFlightGlobal;
  if (gangDemandCacheGlobal && !options.force) {
    gangDemandAdminGlobal=Boolean(
      gangDemandAdminGlobal ||
      (
        cachedAccountStatus &&
        cachedAccountStatusToken===playerAccountSessionToken() &&
        (cachedAccountStatus.admin || cachedAccountStatus.officer)
      )
    );
    renderGangDemandGlobal(gangDemandCacheGlobal);
    renderGangDemandAdminToolsGlobal();
    syncGangDemandAdminFromAccountGlobal(playerAccountSessionToken());
    return gangDemandCacheGlobal;
  }
  const requestPromise=(async()=>{
    const token=playerAccountSessionToken(),box=el("gang-demand-list");
    const sessionEpoch=playerAccountSessionEpoch;
    if (!token) { if (box) box.innerHTML='<div class="empty">🔒 Zaloguj się, aby zobaczyć zapotrzebowanie ekipy.</div>'; return null; }
    try {
      const payload=await cloudflareApi("/gang/demands",{
        token:await cloudflareEnsureSession()
      });
      if (!playerAccountSessionIsCurrent(token,sessionEpoch)) return null;
      if (!payload||!payload.ok) throw new Error(payload&&payload.error ? payload.error : "Nie udało się pobrać zapotrzebowania.");
      gangDemandCacheGlobal=payload;
      gangDemandBlockedIdsGlobal=new Set((Array.isArray(payload.blockedItemIds)?payload.blockedItemIds:[]).map(Number).filter(Number.isFinite));
      // Uprawnienia administratora znamy także z potwierdzonego statusu Konta.
      // Dzięki temu starsza odpowiedź/cache endpointu zapotrzebowania nie ukrywa
      // narzędzi administratora, jeśli samo Konto już poprawnie rozpoznało Admina.
      gangDemandAdminGlobal=Boolean(
        payload.canManageItems ||
        payload.admin ||
        payload.officer ||
        (
          cachedAccountStatus &&
          cachedAccountStatusToken===token &&
          (cachedAccountStatus.admin || cachedAccountStatus.officer)
        )
      );
      renderGangDemandGlobal(payload);
      renderGangDemandAdminToolsGlobal();
      refreshGangDemandChoicesIfOpenGlobal();
      syncGangDemandAdminFromAccountGlobal(token);
      return payload;
    } catch(err) {
      if (!playerAccountSessionIsCurrent(token,sessionEpoch)) return null;
      if (box) box.innerHTML=`<div class="empty">❌ Nie udało się pobrać zapotrzebowania.<br><small>${escapeHtml(err&&err.message ? err.message : "Sprawdź połączenie.")}</small></div>`;
      return null;
    }
  })();
  gangDemandLoadInFlightGlobal=requestPromise;
  try { return await requestPromise; }
  finally {
    if (gangDemandLoadInFlightGlobal===requestPromise) gangDemandLoadInFlightGlobal=null;
  }
}

async function gangDemandCloseGlobal(id,isDelete) {
  const status=el("gang-demand-status");
  if (status) status.textContent="⏳ Zapisuję zmianę…";
  try {
    await cloudflareApi(`/gang/demands/${encodeURIComponent(id)}/close`,{
      method:"POST",token:await cloudflareEnsureSession(),body:{requestId:makeRecipeNonce(),delete:Boolean(isDelete)}
    });
    if (status) status.textContent=isDelete
      ? "✅ Wpis usunięty z aktywnego zapotrzebowania."
      : "✅ Odbiór potwierdzony. Zapotrzebowanie zostało zakończone.";
    gangDemandCacheGlobal=null;
    await loadGangDemandGlobal({force:true});
  }
  catch(err) { if (status) status.textContent="❌ "+(err.message||"Nie udało się zmienić wpisu."); }
}

async function gangDemandOfferGlobal(id,remaining) {
  const status=el("gang-demand-status");
  const raw=window.prompt(`Ile sztuk możesz przekazać? (pozostało ${remaining})`,String(Math.min(1,remaining)));
  if(raw===null)return;
  const amount=Math.floor(Number(raw));
  if(!Number.isFinite(amount)||amount<1){if(status)status.textContent="⚠️ Podaj ilość większą od zera.";return;}
  if(status)status.textContent="⏳ Zapisuję deklarację…";
  try{
    const result=await cloudflareApi(`/gang/demands/${encodeURIComponent(id)}/offers`,{method:"POST",token:await cloudflareEnsureSession(),body:{amount,requestId:makeRecipeNonce()}});
    gangDemandCacheGlobal=null;
    if(status)status.textContent=result.complete?"✅ Zadeklarowano ostatnie brakujące sztuki.":`✅ Zadeklarowano ${result.amount} szt.`;
    await loadGangDemandGlobal({force:true});
  }catch(err){if(status)status.textContent="❌ "+(err.message||"Nie udało się zapisać deklaracji.");}
}

async function gangDemandOfferWithdrawGlobal(id) {
  const status=el("gang-demand-status");
  if(status)status.textContent="⏳ Wycofuję deklarację…";
  try{
    await cloudflareApi(`/gang/demand-offers/${encodeURIComponent(id)}/withdraw`,{method:"POST",token:await cloudflareEnsureSession(),body:{requestId:makeRecipeNonce()}});
    gangDemandCacheGlobal=null;
    if(status)status.textContent="✅ Deklaracja została wycofana.";
    await loadGangDemandGlobal({force:true});
  }catch(err){if(status)status.textContent="❌ "+(err.message||"Nie udało się wycofać deklaracji.");}
}

async function markDemandNotificationReadGlobal(id){
  if(!id)return;
  await cloudflareApi(`/gang/demand-notifications/${encodeURIComponent(id)}/read`,{method:"POST",token:await cloudflareEnsureSession(),body:{}});
}

function showDemandNotificationGlobal(notification){
  if(!notification||document.querySelector(".gang-demand-toast"))return;
  const toast=document.createElement("aside");toast.className="gang-demand-toast";
  toast.innerHTML=`<strong>${notification.kind==="complete"?"✅ Zapotrzebowanie skompletowane":"🤝 Nowa deklaracja"}</strong><span>${escapeHtml(notification.text)}</span><div class="gang-demand-toast-actions"><button type="button" data-demand-toast-close>Zamknij</button><button type="button" class="primary-btn" data-demand-toast-open>Otwórz</button></div>`;
  document.body.appendChild(toast);
  const finish=async open=>{toast.remove();try{await markDemandNotificationReadGlobal(notification.id);}catch{}if(open){await openGangModule("demand-view",{forceRefresh:true});const target=document.getElementById(`demand-${notification.demandId}`);target?.scrollIntoView({behavior:"smooth",block:"center"});}};
  toast.querySelector("[data-demand-toast-close]")?.addEventListener("click",()=>finish(false));
  toast.querySelector("[data-demand-toast-open]")?.addEventListener("click",()=>finish(true));
}

async function checkDemandNotificationsGlobal(){
  if(!playerAccountSessionToken())return;
  try{
    const payload=await cloudflareApi("/gang/demands",{token:await cloudflareEnsureSession()});
    if(!payload||!payload.ok)return;
    gangDemandCacheGlobal=payload;
    const params=new URL(location.href).searchParams,requested=params.get("demand"),notificationId=params.get("demandNotification");
    if(requested){if(notificationId)await markDemandNotificationReadGlobal(notificationId);history.replaceState(null,"",location.pathname+location.hash);await openGangModule("demand-view",{forceRefresh:true});setTimeout(()=>document.getElementById(`demand-${requested}`)?.scrollIntoView({behavior:"smooth",block:"center"}),100);return;}
    const pending=Array.isArray(payload.notifications)?payload.notifications[0]:null;
    if(pending)showDemandNotificationGlobal(pending);
  }catch{}
}

async function markActivityNotificationReadGlobal(id){
  if(!id)return;
  await cloudflareApi(`/notifications/${encodeURIComponent(id)}/read`,{method:"POST",token:await cloudflareEnsureSession(),body:{}});
}

async function openActivityNotificationTargetGlobal(kind){
  if(kind==="garden_ready"){await openGardenModule();return;}
  if(kind==="special_operation_win"){await openGangModule("special-operations-view",{forceRefresh:true});return;}
  if(kind==="distillery_expiring"){await openDistilleryModule("optimizer-view",{forceRefresh:true});}
}

function showActivityNotificationGlobal(notification){
  if(!notification||document.querySelector(".gang-demand-toast"))return;
  const garden=notification.kind==="garden_ready",special=notification.kind==="special_operation_win",toast=document.createElement("aside");toast.className="gang-demand-toast";
  toast.innerHTML=`<strong>${special?"🎁 Wynik Operacji specjalnej":garden?"🌱 Sprawdź Ogród":"⚗️ Rezerwacja niedługo wygaśnie"}</strong><span>${escapeHtml(notification.text)}</span><div class="gang-demand-toast-actions"><button type="button" data-activity-toast-close>Zamknij</button><button type="button" class="primary-btn" data-activity-toast-open>Otwórz</button></div>`;
  document.body.appendChild(toast);
  const finish=async open=>{toast.remove();try{await markActivityNotificationReadGlobal(notification.id);}catch{}if(open)await openActivityNotificationTargetGlobal(notification.kind);};
  toast.querySelector("[data-activity-toast-close]")?.addEventListener("click",()=>finish(false));
  toast.querySelector("[data-activity-toast-open]")?.addEventListener("click",()=>finish(true));
}

async function checkActivityNotificationsGlobal(){
  if(!playerAccountSessionToken())return;
  try{
    const params=new URL(location.href).searchParams,gang=params.get("gang"),activity=params.get("activity"),notificationId=params.get("notification");
    if(gang==="special-operations-view"){if(notificationId)await markActivityNotificationReadGlobal(notificationId);history.replaceState(null,"",location.pathname+location.hash);await openGangModule("special-operations-view",{forceRefresh:true});return;}
    if(activity){if(notificationId)await markActivityNotificationReadGlobal(notificationId);history.replaceState(null,"",location.pathname+location.hash);await openActivityNotificationTargetGlobal(activity==="garden"?"garden_ready":"distillery_expiring");return;}
    const payload=await cloudflareApi("/notifications/pending",{token:await cloudflareEnsureSession()});
    const pending=payload&&Array.isArray(payload.notifications)?payload.notifications[0]:null;
    if(pending)showActivityNotificationGlobal(pending);
  }catch{}
}

async function gangDemandSetTradableGlobal(itemId,blocked) {
  const status=el("gang-demand-status"),item=gangDemandItemGlobal(itemId);
  if (!gangDemandAdminGlobal || !itemId) return;
  if (status) status.textContent=blocked ? `⏳ Oznaczam „${item.name}” jako niewymienialny…` : `⏳ Przywracam „${item.name}” do wyboru…`;
  try {
    await cloudflareApi(`/gang/demand-items/${itemId}/block`,{
      method:"POST",token:await cloudflareEnsureSession(),body:{requestId:makeRecipeNonce(),blocked:Boolean(blocked)}
    });
    gangDemandCacheGlobal=null;
    const confirmedPayload=await loadGangDemandGlobal({force:true});
    if (!confirmedPayload || !Array.isArray(confirmedPayload.blockedItemIds)) {
      throw new Error("Backend nie obsługuje jeszcze trwałej blacklisty. Wgraj jego najnowszą wersję.");
    }
    const saved=gangDemandBlockedIdsGlobal.has(Number(itemId));
    if (saved!==Boolean(blocked)) {
      throw new Error("Serwer nie potwierdził zapisu. Przedmiot nie został zmieniony.");
    }
    if (blocked) {
      if (Number(el("gang-demand-item-id")?.value)===Number(itemId)) {
        el("gang-demand-item-id").value="";
        el("gang-demand-search").value="";
      }
    }
    renderGangDemandChoicesGlobal(el("gang-demand-search")?.value||"");
    renderGangDemandAdminToolsGlobal();
    if (status) status.textContent=blocked ? `✅ „${item.name}” nie będzie już dostępny na liście.` : `✅ „${item.name}” ponownie jest dostępny na liście.`;
  } catch(err) {
    if (status) status.textContent="❌ "+(err.message||"Nie udało się zmienić przedmiotu.");
  }
}

function setupGangDemand() {
  const form=el("gang-demand-form"),search=el("gang-demand-search"),amount=el("gang-demand-amount"),note=el("gang-demand-note"),noteCount=el("gang-demand-note-count");
  const updateNoteCount=()=>{if(noteCount)noteCount.textContent=`${String(note?.value||"").length}/180`;};
  note?.addEventListener("input",updateNoteCount);
  document.querySelectorAll("[data-demand-amount-step]").forEach(button=>button.addEventListener("click",()=>{
    const next=Math.min(9999,Math.max(1,(Number(amount?.value)||1)+Number(button.dataset.demandAmountStep||0)));
    if(amount)amount.value=String(next);
  }));
  search?.addEventListener("input",()=>{
    el("gang-demand-item-id").value="";
    search.classList.remove("is-selected");
    cancelAnimationFrame(gangDemandSearchFrameGlobal);
    gangDemandSearchFrameGlobal=requestAnimationFrame(()=>renderGangDemandChoicesGlobal(search.value));
  });
  search?.addEventListener("focus",()=>renderGangDemandChoicesGlobal(search.value));
  document.querySelectorAll("[data-demand-filter]").forEach(button=>button.addEventListener("click",()=>{
    gangDemandFilterGlobal=button.dataset.demandFilter||"active";
    document.querySelectorAll("[data-demand-filter]").forEach(other=>other.classList.toggle("active",other===button));
    renderGangDemandGlobal(gangDemandCacheGlobal||{entries:[]});
  }));
  form?.addEventListener("submit",async event=>{
    event.preventDefault();
    const status=el("gang-demand-status"),itemId=Number(el("gang-demand-item-id").value),selected=gangDemandItemGlobal(itemId);
    if (!itemId||selected.id!==itemId||el("gang-demand-search").value!==selected.name) { if (status) status.textContent="⚠️ Wybierz przedmiot z listy."; return; }
    if (status) status.textContent="⏳ Dodaję zapotrzebowanie…";
    try {
      const demandData={itemId,amount:Number(el("gang-demand-amount").value),note:el("gang-demand-note").value,priority:el("gang-demand-priority")?.checked?"urgent":"normal"};
      await cloudflareApi("/gang/demands",{
        method:"POST",token:await cloudflareEnsureSession(),body:{...demandData,requestId:makeRecipeNonce()}
      });
      achievementTrack(["gang_demand"]);
      form.reset();
      el("gang-demand-amount").value="1";
      search?.classList.remove("is-selected");
      updateNoteCount();
      gangDemandCacheGlobal=null;
      if (status) status.textContent="✅ Zapotrzebowanie dodane dla całej ekipy.";
      await loadGangDemandGlobal({force:true});
    }
    catch(err) { if (status) status.textContent="❌ "+(err.message||"Nie udało się dodać wpisu."); }
  });
}

// --- Operacje specjalne ---------------------------------------------------
// Podział łupów jest liczony i zapisywany wyłącznie na serwerze. Frontend
// pokazuje dokładnie te wagi, które backend wykorzystał w losowaniu.
let specialOpsCacheGlobal=null;
let specialOpsLoadInFlightGlobal=null;
let specialOpsFilterGlobal="all";
let specialOpsPreferenceStatusTimerGlobal=null;
let specialOpsTransferIndexGlobal=0;
let specialOpsTransferSelectionGlobal=null;
let specialOpsTransferLastActionGlobal=0;

function specialOpsTransferStorageKeyGlobal(batchId){return `menelwars-special-transfer:${String(batchId||"")}`;}
function specialOpsTransferStateGlobal(payload){
  const batch=payload?.batch;if(!batch)return {checked:[],historyAt:0};
  const historyAt=Number((payload.imports||[]).find(row=>row.kind==="history")?.createdAt)||0,key=specialOpsTransferStorageKeyGlobal(batch.id);
  let state={checked:[],historyAt};
  try{const parsed=JSON.parse(localStorage.getItem(key)||"null");if(parsed&&Array.isArray(parsed.checked))state={checked:parsed.checked.map(String),historyAt:Number(parsed.historyAt)||0};}catch{}
  if(historyAt>state.historyAt){state={checked:[],historyAt};try{localStorage.setItem(key,JSON.stringify(state));}catch{}}
  return state;
}
function specialOpsSaveTransferStateGlobal(batchId,state){try{localStorage.setItem(specialOpsTransferStorageKeyGlobal(batchId),JSON.stringify(state));}catch{}}
function specialOpsTransferGroupsGlobal(payload){
  const groups=new Map(),itemOrder=new Map();
  for(const draw of payload?.batch?.draws||[]){
    if(draw.status!=="pending")continue;
    const order=Number(draw.drawOrder)||999999;
    if(!itemOrder.has(draw.itemKey))itemOrder.set(draw.itemKey,order);
    else itemOrder.set(draw.itemKey,Math.min(itemOrder.get(draw.itemKey),order));
    const key=`${draw.itemKey}|${draw.winnerKey}`,existing=groups.get(key);
    if(existing){existing.quantity++;existing.order=Math.min(existing.order,order);}
    else groups.set(key,{key,itemKey:draw.itemKey,itemName:draw.itemName,winnerKey:draw.winnerKey,winner:draw.winner,quantity:1,order});
  }
  return [...groups.values()].sort((a,b)=>(itemOrder.get(a.itemKey)||999999)-(itemOrder.get(b.itemKey)||999999)||a.order-b.order||a.winner.localeCompare(b.winner,"pl"));
}

function specialOpsRenderTransferGlobal(payload){
  const box=el("special-ops-transfer"),batch=payload?.batch;if(!box)return;
  const active=payload?.permissions?.admin&&batch&&(batch.status==="pending"||batch.status==="needs_attention");
  if(!active){box.hidden=true;box.innerHTML="";return;}
  const groups=specialOpsTransferGroupsGlobal(payload);if(!groups.length){box.hidden=true;box.innerHTML="";return;}
  const state=specialOpsTransferStateGlobal(payload),checked=new Set(state.checked);
  if(specialOpsTransferSelectionGlobal?.batchId!==batch.id){
    specialOpsTransferIndexGlobal=Math.max(0,groups.findIndex(row=>!checked.has(row.key)));
  }else{
    const selected=groups.findIndex(row=>row.key===specialOpsTransferSelectionGlobal.key);
    if(selected>=0)specialOpsTransferIndexGlobal=selected;
  }
  if(specialOpsTransferIndexGlobal>=groups.length)specialOpsTransferIndexGlobal=Math.max(0,groups.length-1);
  const current=groups[specialOpsTransferIndexGlobal],isChecked=checked.has(current.key),done=groups.filter(row=>checked.has(row.key)).length;
  specialOpsTransferSelectionGlobal={batchId:batch.id,key:current.key};
  const next=groups[specialOpsTransferIndexGlobal+1],changesItem=next&&next.itemKey!==current.itemKey;
  const transition=changesItem?`<p class="special-ops-transfer-transition"><b>Następny przedmiot: ${escapeHtml(next.itemName)}.</b> Zmień przedmiot w grze przed kolejnym przekazaniem.</p>`:"";
  const stashQuantity=Number((payload.stash||[]).find(row=>row.itemKey===current.itemKey)?.quantity)||0;
  const markedSameItem=groups.filter(row=>row.itemKey===current.itemKey&&row.key!==current.key&&checked.has(row.key)).reduce((sum,row)=>sum+row.quantity,0);
  const estimatedRemaining=Math.max(0,stashQuantity-markedSameItem),useAll=current.quantity>1&&current.quantity===estimatedRemaining;
  const instruction=current.quantity===1
    ?`Wybierz ${current.winner} i kliknij w grze „Przekaż”.`
    :useAll?`Wybierz ${current.winner}, kliknij „Wszystkie” i przekaż cały pozostały stos.`:`Wybierz ${current.winner}, wpisz ${current.quantity} i przekaż wpisaną ilość.`;
  box.hidden=false;
  box.innerHTML=`<section class="special-ops-transfer-card"><header><b>Przekazywanie nagród</b><span>Przydział ${specialOpsTransferIndexGlobal+1} z ${groups.length}</span></header><div class="special-ops-transfer-recipient"><small>ODBIORCA</small><strong>${escapeHtml(current.winner)}</strong></div><div class="special-ops-transfer-item"><small>PRZEKAŻ</small><strong>${escapeHtml(current.itemName)} <b>×${current.quantity}</b></strong></div><p>${escapeHtml(instruction)}</p>${transition}${done===groups.length?'<p role="status">Wszystkie przydziały oznaczone. Zaimportuj Historię gry.</p>':isChecked?'<p role="status">Ten przydział jest oznaczony jako przekazany. Wybierz następną pozycję przyciskiem nawigacji.</p>':""}<div class="special-ops-transfer-progress"><b>${done} z ${groups.length} oznaczonych</b><span>${groups.length-done} pozostało · maks. ${groups.length} wpisów Historii</span></div><div class="special-ops-transfer-nav"><button type="button" data-special-transfer-prev ${specialOpsTransferIndexGlobal===0?"disabled":""}>← Poprzedni</button><button type="button" data-special-transfer-next ${!next?"disabled":""}>${changesItem?`Przejdź do: ${escapeHtml(next.itemName)} →`:"Następny →"}</button></div><button type="button" class="primary-btn special-ops-transfer-confirm" data-special-transfer-confirm>${isChecked?"Cofnij oznaczenie":!next||changesItem?"Przekazane — oznacz ten przydział":"Przekazane — pokaż następnego odbiorcę"}</button><small class="special-ops-transfer-note">To robocza checklista. Ostatecznie przekazania potwierdza import Historii gry.</small></section>`;
  const select=index=>{specialOpsTransferIndexGlobal=index;specialOpsTransferSelectionGlobal={batchId:batch.id,key:groups[index].key};specialOpsRenderTransferGlobal(payload);};
  box.querySelector("[data-special-transfer-prev]")?.addEventListener("click",()=>select(Math.max(0,specialOpsTransferIndexGlobal-1)));
  box.querySelector("[data-special-transfer-next]")?.addEventListener("click",()=>select(Math.min(groups.length-1,specialOpsTransferIndexGlobal+1)));
  box.querySelector("[data-special-transfer-confirm]")?.addEventListener("click",()=>{
    const now=Date.now();if(now-specialOpsTransferLastActionGlobal<500)return;specialOpsTransferLastActionGlobal=now;
    if(isChecked)checked.delete(current.key);else checked.add(current.key);
    const nextState={checked:[...checked],historyAt:Number((payload.imports||[]).find(row=>row.kind==="history")?.createdAt)||state.historyAt||0};specialOpsSaveTransferStateGlobal(batch.id,nextState);
    if(!isChecked){
      const nextIndex=groups.findIndex((row,index)=>index>specialOpsTransferIndexGlobal&&!checked.has(row.key));
      if(nextIndex>=0&&groups[nextIndex].itemKey===current.itemKey){
        specialOpsTransferIndexGlobal=nextIndex;
        specialOpsTransferSelectionGlobal={batchId:batch.id,key:groups[nextIndex].key};
      }
    }
    specialOpsRenderTransferGlobal(payload);
  });
}

function specialOpsItemIconGlobal(name){
  const normalized=String(name||"").trim().toLocaleLowerCase("pl-PL");
  const item=(Array.isArray(window.MENELWARS_GAME_ITEMS)?window.MENELWARS_GAME_ITEMS:[])
    .find(row=>String(row?.[1]||"").trim().toLocaleLowerCase("pl-PL")===normalized);
  const specialIcons={
    ak47:"https://images.menelgame.online/items/ak47_20260914_v1.png",
    "kwit na elitarny set moro":"https://images.menelgame.online/items/kwit-elitarny-moro-20260921.png",
    "kwit na elitarny set szturmowca":"https://images.menelgame.online/items/kwit-elitarny-szturmowiec-20260920.png",
    'obraz "upadła madonna z wielkim cycem"':"https://images.menelgame.online/items/item_upadla_madonna_20260921.png",
    "rzeźba warszawskiej syrenki":"https://images.menelgame.online/items/item_syrenka_warszawska_20260921.png"
  };
  const icon=String(item?.[2]||specialIcons[normalized]||"").trim();
  return icon?`<img src="${escapeHtml(icon)}" alt="" loading="lazy">`:`<span aria-hidden="true">🎁</span>`;
}

function specialOpsDateGlobal(value){
  const timestamp=Number(value)||0;
  if(!timestamp)return "brak";
  const date=new Date(timestamp<100000000000?timestamp*1000:timestamp);
  if(Number.isNaN(date.getTime()))return "brak";
  return date.toLocaleString("pl-PL",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});
}

function specialOpsPreferenceEnabledGlobal(payload,nickKey,itemKey){
  const row=(payload.preferences||[]).find(entry=>entry.nickKey===nickKey&&entry.itemKey===itemKey);
  return row?Boolean(row.enabled):true;
}

function specialOpsCurrentCycleGlobal(payload,itemKey){
  return Number((payload.cycles||[]).find(entry=>entry.itemKey===itemKey)?.cycleNo)||1;
}

function specialOpsCandidateInfoGlobal(payload,item){
  const cycleNo=specialOpsCurrentCycleGlobal(payload,item.itemKey);
  const received=new Set((payload.receipts||[]).filter(row=>row.itemKey===item.itemKey&&Number(row.cycleNo)===cycleNo).map(row=>row.nickKey));
  const active=[],excluded=[];
  for(const player of payload.contributions||[]){
    let reason="";
    if(item.drawEnabled===false)reason="Losowanie wyłączone — przedmiot pozostaje w schowku";
    else if((payload.exclusions||[]).some(row=>row.nickKey===player.nickKey))reason="Nieaktywny — wykluczony z losowań";
    else if(!(Number(player.weight)>0))reason="Brak wkładu — 0% szans";
    else if(!specialOpsPreferenceEnabledGlobal(payload,player.nickKey,item.itemKey))reason="Nie potrzebuje tego przedmiotu";
    else if(item.requiresPreviousAK47&&!(item.eligibleNickKeys||[]).includes(player.nickKey))reason="Nie otrzymał wcześniej AK47 z operacji";
    else if(item.kind==="single"&&received.has(player.nickKey))reason=`Otrzymał już ten przedmiot w cyklu ${cycleNo}`;
    if(reason)excluded.push({...player,reason});else active.push(player);
  }
  const total=active.reduce((sum,row)=>sum+Number(row.weight||0),0);
  return {cycleNo,total,active:active.map(row=>({...row,chance:total?Number(row.weight)/total:0})),excluded};
}

function specialOpsRenderSummaryGlobal(payload){
  const box=el("special-ops-summary");if(!box)return;
  const contributionImport=(payload.imports||[]).find(row=>row.kind==="contribution");
  const stashImport=(payload.imports||[]).find(row=>row.kind==="stash");
  const stashTotal=(payload.stash||[]).reduce((sum,row)=>sum+Number(row.quantity||0),0);
  const contributors=(payload.contributions||[]).filter(row=>Number(row.weight)>0).length;
  const batch=payload.batch;
  const batchText=!batch?"Brak losowania":batch.status==="pending"||batch.status==="needs_attention"?"Oczekuje na przekazanie w grze":batch.status==="manual_closed"?"Zamknięte ręcznie":"Rozliczone";
  box.innerHTML=`<div class="special-ops-summary-card"><b>👥 ${contributors}</b><span>graczy z wkładem</span><small>aktualizacja: ${specialOpsDateGlobal(contributionImport?.createdAt)}</small></div><div class="special-ops-summary-card"><b>📦 ${stashTotal}</b><span>sztuk w schowku</span><small>aktualizacja: ${specialOpsDateGlobal(stashImport?.createdAt)}</small></div><div class="special-ops-summary-card ${batch&&(batch.status==="pending"||batch.status==="needs_attention")?"attention":""}"><b>🎲 ${escapeHtml(batchText)}</b><span>${batch?`seria z ${specialOpsDateGlobal(batch.createdAt)}`:"Najpierw zaimportuj dane"}</span></div>`;
}

function specialOpsRenderPreferencesGlobal(payload){
  const box=el("special-ops-preferences");if(!box)return;
  const query=String(el("special-ops-search")?.value||"").trim().toLocaleLowerCase("pl-PL"),me=payload.me?.nickKey;
  const stashKeys=new Set((payload.stash||[]).map(row=>row.itemKey));
  const items=[...(payload.items||[])].sort((a,b)=>Number(stashKeys.has(b.itemKey))-Number(stashKeys.has(a.itemKey))||Number(a.priority)-Number(b.priority));
  const visible=items.filter(item=>{
    const enabled=specialOpsPreferenceEnabledGlobal(payload,me,item.itemKey);
    return (!query||String(item.itemName).toLocaleLowerCase("pl-PL").includes(query))&&(specialOpsFilterGlobal==="all"||(specialOpsFilterGlobal==="enabled"?enabled:!enabled));
  });
  box.innerHTML=visible.map(item=>{
    const enabled=specialOpsPreferenceEnabledGlobal(payload,me,item.itemKey),cycle=specialOpsCurrentCycleGlobal(payload,item.itemKey);
    const received=item.kind==="single"&&(payload.receipts||[]).some(row=>row.itemKey===item.itemKey&&row.nickKey===me&&Number(row.cycleNo)===cycle);
    return `<article class="special-ops-pref-card${enabled?"":" disabled"}"><div class="special-ops-item-icon">${specialOpsItemIconGlobal(item.itemName)}</div><div class="special-ops-pref-copy"><strong>${escapeHtml(item.itemName)}</strong><small>${item.kind==="single"?`Pojedynczy · cykl ${cycle}`:item.finalReserve?"Zabezpieczenie końcowe · po 1 szt.":`Wielosztukowy · pakiet do ${Number(item.bundleSize)||1} szt.`}${received?" · ✅ już otrzymany w tym cyklu":""}${item.drawEnabled===false?" · Losowanie wyłączone — zostaje w schowku":""}${item.requiresPreviousAK47?" · Tylko dla wcześniejszych odbiorców AK47 z operacji":""}</small></div><button type="button" class="special-ops-switch${enabled?" active":""}" role="switch" aria-checked="${enabled?"true":"false"}" ${item.drawEnabled===false?'disabled title="Losowanie tego przedmiotu jest wyłączone"':""} data-special-pref="${escapeHtml(item.itemKey)}" data-special-enabled="${enabled?"1":"0"}"><span aria-hidden="true"></span><b>${enabled?"Chcę":"Nie chcę"}</b></button></article>`;
  }).join("")||'<div class="empty">Nie znaleziono przedmiotów dla wybranego filtra.</div>';
  box.querySelectorAll("[data-special-pref]").forEach(button=>button.addEventListener("click",()=>specialOpsSavePreferenceGlobal(button.dataset.specialPref,button.dataset.specialEnabled!=="1",me,button)));
}

function specialOpsRenderStashGlobal(payload){
  const box=el("special-ops-stash");if(!box)return;
  const items=new Map((payload.items||[]).map(item=>[item.itemKey,item]));
  const stackTotal=(payload.stash||[]).reduce((sum,stash)=>sum+(items.get(stash.itemKey)?.kind==="stack"?Number(stash.quantity)||0:0),0);
  const stackCap=stackTotal?Math.max(1,Math.ceil(stackTotal*0.1)):0;
  const rules=stackTotal?`<div class="submit-info special-ops-rules"><b>Wielosztuki: ${stackTotal} szt. · limit ${stackCap} na gracza</b><span>Losowanie rotacyjne według kolejności poniżej. Gdy liczba pozostałych sztuk zrówna się z liczbą uprawnionych osób bez nagrody, system przydzieli końcówkę po jednej sztuce, o ile pozwalają na to preferencje.</span></div>`:"";
  const cards=(payload.stash||[]).map(stash=>{
    const item=items.get(stash.itemKey)||{...stash,kind:"single",priority:999},info=specialOpsCandidateInfoGlobal(payload,item);
    const chances=info.active.map(row=>`<li><span>${escapeHtml(row.nick)}</span><b>${(row.chance*100).toLocaleString("pl-PL",{minimumFractionDigits:2,maximumFractionDigits:2})}%</b></li>`).join("");
    const omitted=info.excluded.map(row=>`<li><span>${escapeHtml(row.nick)}</span><small>${escapeHtml(row.reason)}</small></li>`).join("");
    return `<article class="special-ops-stash-card"><header><div class="special-ops-item-icon">${specialOpsItemIconGlobal(stash.itemName)}</div><div><strong>${escapeHtml(stash.itemName)}</strong><small>${item.kind==="single"?`Pojedynczy · cykl ${info.cycleNo}`:"Wielosztukowy"}</small></div><b class="special-ops-qty">×${Number(stash.quantity)||0}</b></header><div class="special-ops-eligibility"><b>${info.active.length} aktywnych kandydatów</b><span>Łączna waga: ${info.total.toLocaleString("pl-PL",{maximumFractionDigits:4})}</span></div><details><summary>Pokaż szanse${info.excluded.length?` i ${info.excluded.length} wykluczeń`:""}</summary><ul class="special-ops-chances">${chances||"<li>Brak aktywnych kandydatów.</li>"}</ul>${info.excluded.length?`<b class="special-ops-omitted-title">Pominięci</b><ul class="special-ops-omitted">${omitted}</ul>`:""}</details></article>`;
  }).join("")||'<div class="empty">📦 Schowek nie został jeszcze zaimportowany albo jest pusty.</div>';
  box.innerHTML=rules+cards;
}

function specialOpsRenderResultsGlobal(payload){
  const box=el("special-ops-results"),batch=payload.batch;if(!box)return;
  const auditRows=(payload.audit||[]).filter(row=>row.action==="manual_close"||row.action==="departed_prizes_cancelled"||(row.action==="import_history"&&Number(row.details?.units)>0)||(row.action==="preference"&&row.actorKey!==row.targetNickKey)).slice(0,20);
  const auditHtml=auditRows.length?`<details class="special-ops-proof"><summary>📜 Historia zmian (${auditRows.length})</summary>${auditRows.map(row=>{
    const target=(payload.players||payload.contributions||[]).find(player=>player.nickKey===row.targetNickKey)?.nick||row.targetNickKey||"gracz";
    if(row.action==="participation_import")return `<article><b>${escapeHtml(row.actor)} zaimportował nieaktywnych graczy</b><small>${specialOpsDateGlobal(row.createdAt)} · próg ${Number(row.details?.days)||3} dni · ${(row.details?.players||[]).map(p=>escapeHtml(p.nick)).join(", ")||"brak graczy spełniających próg"}</small></article>`;
    if(row.action==="participation")return `<article><b>${escapeHtml(row.actor)} ${row.details?.excluded?"wykluczył z losowań":"przywrócił do losowań"}: ${escapeHtml(row.details?.nick||target)}</b><small>${specialOpsDateGlobal(row.createdAt)} · nieaktywność · dotyczy kolejnych losowań</small></article>`;
    if(row.action==="preference")return `<article><b>${escapeHtml(row.actor)} zmienił preferencję gracza ${escapeHtml(target)}${row.details?.itemName?` · ${escapeHtml(row.details.itemName)}`:""}</b><small>${specialOpsDateGlobal(row.createdAt)} · ${row.details?.enabled?"bierze udział":"nie potrzebuje"}</small></article>`;
    if(row.action==="import_history"){
      const confirmed=Math.max(0,Number(row.details?.confirmed)||0),mismatches=Math.max(0,Number(row.details?.mismatches)||0),pending=Math.max(0,Number(row.details?.pending)||0),transferred=confirmed+mismatches;
      if(row.details?.grouped){
        const total=Math.max(0,Number(row.details.total)||0),manual=Math.max(0,Number(row.details.manual)||0);
        return `<article><b>Potwierdzanie przydziałów · przekazano ${transferred}/${total} szt.</b><small>${specialOpsDateGlobal(row.createdAt)} · ostatni zapis: ${escapeHtml(row.actor)}${mismatches?` · rozbieżności odbiorców: ${mismatches}`:""}${manual?` · potwierdzono ręcznie: ${manual}`:""}${pending?` · oczekuje: ${pending}`:" · seria rozliczona"}</small></article>`;
      }
      return `<article><b>${escapeHtml(row.actor)} zaimportował Historię przydziałów</b><small>${specialOpsDateGlobal(row.createdAt)} · usunięto ze schowka ${transferred} przekazanych szt.${mismatches?` · różnice: ${mismatches}`:""}${pending?` · pozostało w schowku: ${pending}`:" · schowek serii rozliczony"}</small></article>`;
    }
    if(row.action==="departed_prizes_cancelled")return `<article><b>${escapeHtml(row.details?.nick||target)} opuścił gang — anulowano nieprzekazane przydziały</b><small>${specialOpsDateGlobal(row.createdAt)} · ${Math.max(0,Number(row.details?.cancelledPrizes)||0)} szt. pozostało w schowku do kolejnego losowania${row.details?.autoClosed?" · serię zamknięto automatycznie":""}</small></article>`;
    return `<article><b>${escapeHtml(row.actor)} zamknął serię ręcznie</b><small>${specialOpsDateGlobal(row.createdAt)}${row.details?.reason?` · ${escapeHtml(row.details.reason)}`:""}</small></article>`;
  }).join("")}</details>`:"";
  if(!batch||!Array.isArray(batch.draws)||!batch.draws.length){box.innerHTML='<div class="empty">Nie wykonano jeszcze żadnego losowania.</div>'+auditHtml;return;}
  const byItem=new Map(),byPlayer=new Map();
  for(const draw of batch.draws.filter(draw=>draw.status!=="cancelled")){
    const item=byItem.get(draw.itemKey)||{name:draw.itemName,rows:new Map()};item.rows.set(draw.winner,(item.rows.get(draw.winner)||0)+1);byItem.set(draw.itemKey,item);
    const player=byPlayer.get(draw.winner)||new Map();player.set(draw.itemName,(player.get(draw.itemName)||0)+1);byPlayer.set(draw.winner,player);
  }
  const proofGroups=[];
  for(const draw of batch.draws){
    const previous=proofGroups[proofGroups.length-1],sameBundle=previous&&previous.itemKey===draw.itemKey&&previous.winnerKey===draw.winnerKey&&previous.randomUint32===draw.randomUint32&&previous.status===draw.status;
    if(sameBundle)previous.quantity++;
    else proofGroups.push({...draw,quantity:1});
  }
  const status=batch.status==="pending"||batch.status==="needs_attention"?"⏳ Oczekuje na potwierdzenie Historii gry":batch.status==="manual_closed"?"⚠️ Zamknięte ręcznie":"✅ Potwierdzone";
  box.innerHTML=`<div class="special-ops-batch-head"><b>${status}</b><small>Losował: ${escapeHtml(batch.createdBy)} · ${specialOpsDateGlobal(batch.createdAt)}</small>${batch.closeReason?`<p>${escapeHtml(batch.closeReason)}</p>`:""}</div><div class="special-ops-result-columns"><section><h4>Według przedmiotów</h4>${[...byItem.values()].map(item=>`<article><strong>${escapeHtml(item.name)}</strong>${[...item.rows].map(([nick,count])=>`<span>${escapeHtml(nick)} <b>×${count}</b></span>`).join("")}</article>`).join("")}</section><section><h4>Według graczy</h4>${[...byPlayer].map(([nick,items])=>`<article><strong>${escapeHtml(nick)}</strong>${[...items].map(([name,count])=>`<span>${escapeHtml(name)} <b>×${count}</b></span>`).join("")}</article>`).join("")}</section></div><details class="special-ops-proof"><summary>🔎 Publiczny zapis losowania (${proofGroups.length} przydziałów · ${batch.draws.length} szt.)</summary>${proofGroups.map((draw,index)=>{const guaranteed=(draw.candidates||[]).some(row=>row.finalGuarantee),cancelled=draw.status==="cancelled";return `<article><b>${index+1}. ${escapeHtml(draw.itemName)}${draw.quantity>1?` ×${draw.quantity}`:""} → ${escapeHtml(draw.winner)}${cancelled?" · ANULOWANO":""}</b><small>${cancelled?`${escapeHtml(draw.note||"Gracz opuścił gang; przedmiot pozostał w schowku.")} · `:""}${guaranteed?"Końcowe zabezpieczenie · ":""}Liczba losowa: ${(Number(draw.randomRatio)*100).toFixed(6)}% · kandydatów: ${draw.candidates.length}</small><details><summary>Wagi i przedziały</summary><ul>${draw.candidates.map(row=>`<li><span>${escapeHtml(row.nick)} · waga ${Number(row.weight).toLocaleString("pl-PL")}</span><b>${(Number(row.chance)*100).toFixed(4)}% · ${(Number(row.rangeStart)*100).toFixed(4)}–${(Number(row.rangeEnd)*100).toFixed(4)}%</b></li>`).join("")}</ul></details></article>`;}).join("")}</details>${auditHtml}`;
}

function specialOpsRenderAdminGlobal(payload){
  const admin=el("special-ops-admin"),prefs=el("special-ops-admin-preferences"),draw=el("special-ops-draw"),manual=el("special-ops-manual-close-box");
  if(admin)admin.hidden=!payload.permissions?.admin;if(!payload.permissions?.admin)return;
  const pending=payload.batch&&(payload.batch.status==="pending"||payload.batch.status==="needs_attention");
  if(draw){draw.disabled=Boolean(pending)||!(payload.stash||[]).length||!(payload.contributions||[]).some(row=>Number(row.weight)>0);draw.textContent=pending?"⏳ Najpierw rozlicz obecną serię":"🎲 Rozlosuj cały schowek";}
  if(manual)manual.hidden=!(pending&&Number(payload.permissions?.adminTier)>=2);
  if(prefs){
    const participationPlayers=[...new Map([...(payload.contributions||[]),...(payload.exclusions||[])].map(p=>[p.nickKey,p])).values()].sort((a,b)=>a.nick.localeCompare(b.nick,'pl'));
    const excludedKeys=new Set((payload.exclusions||[]).map(p=>p.nickKey));
    const players=(payload.players?.length?payload.players:payload.contributions)||[],items=payload.items||[];
    prefs.innerHTML=`<details><summary>👥 Korekta preferencji gracza</summary><div class="special-ops-admin-pref-row"><select id="special-ops-admin-player" aria-label="Gracz">${players.map(row=>`<option value="${escapeHtml(row.nickKey)}">${escapeHtml(row.nick)}</option>`).join("")}</select><select id="special-ops-admin-item" aria-label="Przedmiot">${items.map(row=>`<option value="${escapeHtml(row.itemKey)}">${escapeHtml(row.itemName)}</option>`).join("")}</select><select id="special-ops-admin-enabled" aria-label="Udział"><option value="1">Bierze udział</option><option value="0">Nie potrzebuje</option></select><button type="button" id="special-ops-admin-pref-save">Zapisz korektę</button></div><small>Zmiana jest publicznie zapisywana wraz z nickiem administratora.</small></details>`;
    prefs.insertAdjacentHTML("beforeend",`<details><summary>👥 Udział nieaktywnych graczy</summary><p class="muted">Odznacz gracza, aby wykluczyć go ze wszystkich kolejnych losowań. Zaznacz ponownie, aby przywrócić udział. Wkład i historia nagród pozostają zapisane.</p>${participationPlayers.map(player=>`<label class="special-participation-row"><input type="checkbox" data-special-participation="${escapeHtml(player.nickKey)}" ${excludedKeys.has(player.nickKey)?"":"checked"}> <span>${escapeHtml(player.nick)}${excludedKeys.has(player.nickKey)?" — wykluczony":""}</span></label>`).join("")}</details>`);
    specialOpsMountActivityImportGlobal(prefs);
    prefs.querySelectorAll('[data-special-participation]').forEach(input=>input.addEventListener('change',()=>specialOpsSaveParticipationGlobal(input)));
    el("special-ops-admin-pref-save")?.addEventListener("click",()=>specialOpsSavePreferenceGlobal(el("special-ops-admin-item").value,el("special-ops-admin-enabled").value==="1",el("special-ops-admin-player").value));
  }
}

function specialOpsMountActivityImportGlobal(host){
  host.insertAdjacentHTML('beforeend',`<details><summary>📥 Import nieaktywnych z listy członków</summary><p class="muted">Wklej całą stronę „Gang - Członkowie”. Import wykluczy osoby nieobecne co najmniej przez podaną liczbę dni. Nie przywraca automatycznie wcześniej wykluczonych graczy.</p><label>Nieobecność od ilu dni? <input id="special-activity-days" type="number" min="1" max="365" step="1" value="3"></label><textarea id="special-activity-text" rows="6" maxlength="100000" placeholder="Gang → Członkowie → skopiuj całą stronę"></textarea><button type="button" id="special-activity-preview">Sprawdź listę</button><div id="special-activity-status" role="status"></div><button type="button" id="special-activity-apply" class="primary-btn" hidden>Zapisz wykluczenia wskazanych graczy</button></details>`);
  let prepared=null;
  const button=el('special-activity-preview'),apply=el('special-activity-apply'),status=el('special-activity-status'),text=el('special-activity-text'),days=el('special-activity-days');
  const reset=()=>{prepared=null;apply.hidden=true;status.textContent='';};text.addEventListener('input',reset);days.addEventListener('input',reset);
  button.addEventListener('click',async()=>{
    if(!days.reportValidity())return;
    const body={text:text.value,days:Number(days.value)};button.disabled=true;prepared=null;apply.hidden=true;status.textContent='Sprawdzam listę…';
    try{const result=await cloudflareApi('/admin/gang/special-operations/activity-import',{method:'POST',token:await cloudflareEnsureSession(),body});
      if(text.value!==body.text||Number(days.value)!==body.days){status.textContent='Dane się zmieniły. Sprawdź listę ponownie.';return;}
      prepared=body;const rows=result.preview.players;status.innerHTML=`<p><b>Podgląd — wykluczenia nie są jeszcze zapisane.</b></p><p>Odczytano ${result.preview.total} członków. Próg: ${body.days} dni. Do wykluczenia: <b>${rows.length}</b>.</p>${rows.map(p=>`<div>${escapeHtml(p.nick)} — ${escapeHtml(p.activity)}</div>`).join('')}`;apply.hidden=!rows.length;
    }catch(err){status.textContent='❌ '+err.message;}finally{button.disabled=false;}
  });
  apply.addEventListener('click',async()=>{
    if(!prepared)return;apply.disabled=true;
    try{await cloudflareApi('/admin/gang/special-operations/activity-import',{method:'POST',token:await cloudflareEnsureSession(),body:{...prepared,apply:true,requestId:makeRecipeNonce()}});specialOpsCacheGlobal=null;await loadSpecialOperationsGlobal({force:true});el('special-ops-admin-status').textContent='✅ Wykluczono nieaktywnych graczy z kolejnych losowań.';}
    catch(err){status.textContent='❌ '+err.message;}finally{apply.disabled=false;}
  });
}

async function specialOpsSaveParticipationGlobal(input){
  const excluded=!input.checked;input.disabled=true;
  try{await cloudflareApi('/admin/gang/special-operations/participation',{method:'POST',token:await cloudflareEnsureSession(),body:{nickKey:input.dataset.specialParticipation,excluded,requestId:makeRecipeNonce()}});specialOpsCacheGlobal=null;await loadSpecialOperationsGlobal({force:true});el('special-ops-admin-status').textContent=excluded?'✅ Gracz wykluczony z kolejnych losowań.':'✅ Gracz ponownie bierze udział w losowaniach.';}
  catch(err){input.checked=excluded;el('special-ops-admin-status').textContent='❌ '+err.message;}
  finally{input.disabled=false;}
}

function specialOpsRenderGlobal(payload){
  const excludedBox=el('special-ops-exclusions');if(excludedBox){const rows=payload?.exclusions||[];excludedBox.hidden=false;excludedBox.textContent='Nieaktywni poza losowaniem: '+(rows.map(x=>x.nick).join(', ')||'brak zapisanych wykluczeń');}

  if(!payload)return;specialOpsRenderSummaryGlobal(payload);specialOpsRenderPreferencesGlobal(payload);specialOpsRenderStashGlobal(payload);specialOpsRenderTransferGlobal(payload);specialOpsRenderResultsGlobal(payload);specialOpsRenderAdminGlobal(payload);
}

async function loadSpecialOperationsGlobal(options={}){
  if(specialOpsLoadInFlightGlobal)return specialOpsLoadInFlightGlobal;
  if(specialOpsCacheGlobal&&!options.force){specialOpsRenderGlobal(specialOpsCacheGlobal);return specialOpsCacheGlobal;}
  const promise=(async()=>{try{const payload=await cloudflareApi("/gang/special-operations",{token:await cloudflareEnsureSession()});specialOpsCacheGlobal=payload;specialOpsRenderGlobal(payload);return payload;}catch(err){const message=escapeHtml(err?.message||"Nie udało się pobrać danych.");["special-ops-summary","special-ops-preferences","special-ops-stash","special-ops-results"].forEach(id=>{const node=el(id);if(node)node.innerHTML=`<div class="empty">❌ ${message}</div>`;});return null;}})();
  specialOpsLoadInFlightGlobal=promise;try{return await promise;}finally{if(specialOpsLoadInFlightGlobal===promise)specialOpsLoadInFlightGlobal=null;}
}

async function specialOpsSavePreferenceGlobal(itemKey,enabled,nickKey,input){
  if(input)input.disabled=true;const status=el("special-ops-preference-status"),adminStatus=el("special-ops-admin-status");
  if(specialOpsPreferenceStatusTimerGlobal){clearTimeout(specialOpsPreferenceStatusTimerGlobal);specialOpsPreferenceStatusTimerGlobal=null;}
  if(status)status.textContent="⏳ Zapisuję preferencję…";
  try{await cloudflareApi("/gang/special-operations/preference",{method:"POST",token:await cloudflareEnsureSession(),body:{itemKey,enabled:Boolean(enabled),nickKey,requestId:makeRecipeNonce()}});specialOpsCacheGlobal=null;const confirmation=enabled?"✅ Bierzesz udział w losowaniu tego przedmiotu.":"✅ Nie bierzesz udziału w losowaniu tego przedmiotu.";if(status)status.textContent=confirmation;if(adminStatus)adminStatus.textContent="✅ Preferencja została zapisana.";await loadSpecialOperationsGlobal({force:true});specialOpsPreferenceStatusTimerGlobal=setTimeout(()=>{const current=el("special-ops-preference-status");if(current?.textContent===confirmation)current.textContent="";specialOpsPreferenceStatusTimerGlobal=null;},3500);}
  catch(err){if(input)input.disabled=false;const message="❌ "+(err?.message||"Nie udało się zapisać preferencji.");if(status)status.textContent=message;if(adminStatus)adminStatus.textContent=message;}
}

async function specialOpsImportGlobal(kind){
  const map={contribution:["special-ops-contribution-text","/admin/gang/special-operations/contribution-import","wkład"],stash:["special-ops-stash-text","/admin/gang/special-operations/stash-import","schowek"],history:["special-ops-history-text","/admin/gang/special-operations/history-import","historię"]},config=map[kind],status=el("special-ops-admin-status"),text=String(el(config[0])?.value||"").trim();
  if(!text){if(status)status.textContent="⚠️ Najpierw wklej całą stronę z gry.";return;}if(status)status.textContent=`⏳ Odczytuję ${config[2]}…`;
  try{const result=await cloudflareApi(config[1],{method:"POST",token:await cloudflareEnsureSession(),body:{text,requestId:makeRecipeNonce()}});if(status)status.textContent=`✅ Zaimportowano ${config[2]}.${result.summary?.warnings?.length?" "+result.summary.warnings.join(" "):""}`;specialOpsCacheGlobal=null;await loadSpecialOperationsGlobal({force:true});}
  catch(err){if(status)status.textContent="❌ "+(err?.message||"Import nie powiódł się.");}
}

async function specialOpsDrawGlobal(){
  const payload=specialOpsCacheGlobal;if(!payload)return;const status=el("special-ops-admin-status"),total=(payload.stash||[]).reduce((sum,row)=>sum+Number(row.quantity||0),0);
  if(String(el('special-activity-text')?.value||'').trim()){
    if(status)status.textContent='Najpierw zapisz wykluczenia z wklejonej listy albo wyczyść formularz importu. Sam podgląd nie zmienia udziału graczy.';
    el('special-activity-text')?.closest('details')?.setAttribute('open','');return;
  }
  if(!window.confirm(`Rozlosować cały schowek (${total} szt.)? Wyniki zostaną zapisane na stałe i nie można ich losować ponownie.`))return;
  if(status)status.textContent="⏳ Trwa bezpieczne losowanie całego schowka…";
  try{const result=await cloudflareApi("/admin/gang/special-operations/draw",{method:"POST",token:await cloudflareEnsureSession(),body:{requestId:makeRecipeNonce()}});if(status)status.textContent=`✅ Rozdzielono ${result.drawCount} szt. między ${result.winnerCount} graczy. Teraz przekaż przedmioty w grze i zaimportuj Historię.`;specialOpsCacheGlobal=null;await loadSpecialOperationsGlobal({force:true});}
  catch(err){if(status)status.textContent="❌ "+(err?.message||"Losowanie nie powiodło się.");}
}

async function specialOpsManualCloseGlobal(){
  const payload=specialOpsCacheGlobal,reason=String(el("special-ops-manual-reason")?.value||"").trim(),status=el("special-ops-admin-status");if(!payload?.batch)return;
  if(reason.length<10){if(status)status.textContent="⚠️ Podaj publiczny powód (minimum 10 znaków).";return;}if(!window.confirm("Awaryjnie zamknąć serię według wylosowanych odbiorców? Ta decyzja będzie publiczna."))return;
  try{await cloudflareApi("/admin/gang/special-operations/manual-close",{method:"POST",token:await cloudflareEnsureSession(),body:{batchId:payload.batch.id,reason,requestId:makeRecipeNonce()}});if(status)status.textContent="✅ Seria została awaryjnie zamknięta i publicznie opisana.";specialOpsCacheGlobal=null;await loadSpecialOperationsGlobal({force:true});}catch(err){if(status)status.textContent="❌ "+(err?.message||"Nie udało się zamknąć serii.");}
}

function setupSpecialOperationsGlobal(){
  el("special-ops-search")?.addEventListener("input",()=>specialOpsRenderPreferencesGlobal(specialOpsCacheGlobal||{items:[],preferences:[],me:{}}));
  document.querySelectorAll("[data-special-filter]").forEach(button=>button.addEventListener("click",()=>{specialOpsFilterGlobal=button.dataset.specialFilter||"all";document.querySelectorAll("[data-special-filter]").forEach(other=>other.classList.toggle("active",other===button));specialOpsRenderPreferencesGlobal(specialOpsCacheGlobal||{items:[],preferences:[],me:{}});}));
  el("special-ops-import-contribution")?.addEventListener("click",()=>specialOpsImportGlobal("contribution"));
  el("special-ops-import-stash")?.addEventListener("click",()=>specialOpsImportGlobal("stash"));
  el("special-ops-import-history")?.addEventListener("click",()=>specialOpsImportGlobal("history"));
  el("special-ops-draw")?.addEventListener("click",specialOpsDrawGlobal);el("special-ops-manual-close")?.addEventListener("click",specialOpsManualCloseGlobal);
}

let adminSubmissionsCache = null;
let adminSubmissionsCacheAt = 0;
let adminSubmissionsCacheToken = "";
let adminSubmissionsInFlight = null;
// Kilka kliknięć może zakończyć się w innej kolejności. Ten zbiór sprawia,
// że kafelek wysłany do serwera nie wraca na chwilę po starszym odczycie.
const adminPendingSubmissionRows = new Set();
const ADMIN_SUBMISSIONS_CACHE_TTL_MS = 60 * 1000;

function invalidateAdminSubmissionsCache() {
  adminSubmissionsCache = null;
  adminSubmissionsCacheAt = 0;
  adminSubmissionsCacheToken = "";
}

async function fetchAdminSubmissionsPayload(options={}) {
  const force = Boolean(options.force);
  const token = adminToken();
  const sessionToken = playerAccountSessionToken();
  const sessionEpoch = playerAccountSessionEpoch;

  if (!token) {
    invalidateAdminSubmissionsCache();
    return null;
  }

  if (
    !force &&
    adminSubmissionsCache &&
    adminSubmissionsCacheToken === token &&
    Date.now() - adminSubmissionsCacheAt < ADMIN_SUBMISSIONS_CACHE_TTL_MS
  ) {
    return adminSubmissionsCache;
  }

  if (adminSubmissionsInFlight) {
    return adminSubmissionsInFlight;
  }

  const requestPromise = (async () => {
      const payload = await cloudflareApi("/admin/distillery",{
        token:await cloudflareEnsureSession()
      });

      if (!playerAccountSessionIsCurrent(sessionToken,sessionEpoch) || adminToken() !== token) {
        return null;
      }

      if (payload && payload.ok) {
        adminSubmissionsCache = payload;
        adminSubmissionsCacheAt = Date.now();
        adminSubmissionsCacheToken = token;
      }

      return payload;
  })();

  adminSubmissionsInFlight = requestPromise;

  try {
    return await requestPromise;
  } finally {
    if (adminSubmissionsInFlight === requestPromise) {
      adminSubmissionsInFlight = null;
    }
  }
}

async function loadAdminSubmissions(options={}) {

  const token =
    adminToken();
  const sessionToken = playerAccountSessionToken();
  const sessionEpoch = playerAccountSessionEpoch;

  if (!token) {
    showAdminLogin();
    return;
  }

  el("admin-status").textContent =
    "Pobieranie zgłoszeń...";

  try {

    const payload =
      await fetchAdminSubmissionsPayload(options);

    if (!playerAccountSessionIsCurrent(sessionToken,sessionEpoch) || adminToken() !== token) return;

    if (
      !payload ||
      !payload.ok
    ) {

      if (
        payload &&
        String(
          payload.error || ""
        )
          .toLowerCase()
          .includes(
            "brak dostępu"
          )
      ) {

        setAdminToken("");

        showAdminLogin(
          "Sesja administratora wygasła."
        );

        return;
      }

      throw new Error(
        payload &&
        payload.error
          ? payload.error
          : "Nie udało się pobrać zgłoszeń."
      );
    }

    const submissions =
      Array.isArray(
        payload.submissions
      )
        ? payload.submissions
        : [];

    const visibleSubmissions = submissions.filter(
      item => !adminPendingSubmissionRows.has(String(item && item.row))
    );

    setAdminSectionBadge(
      "admin-section-submissions",
      visibleSubmissions.length
    );

    // Zbiorczy badge też aktualizujemy po pełnym odczycie sekcji.
    loadAdminDashboardStatus().catch(()=>{});

    el(
      "admin-submissions"
    ).innerHTML =
      visibleSubmissions.length

        ? visibleSubmissions
            .map(
              adminSubmissionCard
            )
            .join("")

        : `
            <div
              style="
                padding:14px;
                border:1px solid #bad7ba;
                border-radius:8px;
                background:#eef7ee;
              ">
              ✅ Brak zgłoszeń oczekujących na weryfikację.
            </div>
          `;

	document
  .querySelectorAll(
    "#admin-submissions [data-admin-action]"
  )
  .forEach(button => {

    button.addEventListener(
      "click",
      () => {

        const row = button.dataset.row;

        const newStatus =
          button.dataset.adminAction;

        setAdminSubmissionStatus(
          row,
          newStatus,
          button,
          button.dataset.correction === "1"
        );
      }
    );
  });

    el("admin-status").textContent =
      "";

  } catch (err) {

    if (!adminWarmSilent) {
      el("admin-status").textContent =
        err && err.message
          ? err.message
          : "Nie udało się pobrać zgłoszeń.";
    }
  }
}

function formatAdminDate(value) {

  const m =
    /^(\d{4})-(\d{2})-(\d{2})$/
      .exec(String(value || ""));

  if (!m) {
    return value || "—";
  }

  return `${m[3]}.${m[2]}.${m[1]}`;
}

function adminPlayerRow(player) {

  return `
    <div
      style="
        display:flex;
        justify-content:space-between;
        align-items:center;
        gap:10px;
        padding:7px 9px;
        margin-bottom:5px;
        border:1px solid #d8c7aa;
        border-radius:7px;
        background:#fffdf8;
      "
    >

      <strong>
        ${escapeHtml(player.nick)}
      </strong>

      <button
        type="button"
        data-delete-player="${escapeHtml(player.nick)}"
        style="
          background:#fff0f0;
          border-color:#d9aaaa;
          white-space:nowrap;
        "
      >
        🗑 Usuń
      </button>

    </div>
  `;
}

async function loadAdminPlayers() {

  const token =
    adminToken();

  const box =
    el("admin-players-list");

  const status =
    el("admin-players-status");

  if (
    !token ||
    !box ||
    !status
  ) {
    return;
  }


  status.textContent =
    "Pobieranie graczy...";


  try {

    const payload = await cloudflareApi("/admin/payments",{
      token:await cloudflareEnsureSession()
    });


    if (
      !payload ||
      !payload.ok
    ) {

      throw new Error(
        payload &&
        payload.error
          ? payload.error
          : "Nie udało się pobrać graczy."
      );
    }


    const players =
      Array.isArray(
        payload.players
      )
        ? payload.players
        : [];


    // Lista graczy jest od v20.5 renderowana wspólnie
    // z uprawnieniami w account-admin-permissions.
    // Ten element zostaje tylko dla kompatybilności starego kodu.
    box.innerHTML = "";


    status.textContent = "";

    await runtimeLoaderFinish(
      "✅ Dane sprawdzone"
    );


  } catch (err) {

    status.textContent =
      err && err.message
        ? err.message
        : "Nie udało się pobrać graczy.";
  }
}

async function addAdminPlayer(event) {

  event.preventDefault();


  const token =
    adminToken();

  const input =
    el("admin-player-nick");

  const status =
    el("admin-players-status");


  const nick =
    String(
      input.value || ""
    ).trim();


  if (!nick) {

    status.textContent =
      "Podaj nick gracza.";

    return;
  }


  status.textContent =
    "Dodawanie gracza...";

  adminLoaderTexts(
    "playerAdd"
  );

  criticalOperationStart(
    "➕ Dodaję gracza…",
    "Aktualizuję roster i snapshot Wpłat."
  );

  try {

    await confirmedAdminMutationPost(
      "adminAddPlayer",
      {
        action:"adminAddPlayer",
        token,
        nick
      },
      {token}
    );


    input.value = "";

    status.textContent =
      `✅ Dodano gracza ${nick}.`;


    await loadAdminPlayers();
    await loadAccountAdminPermissions();

    await loadAdminPaymentsStatus();

    await runtimeLoaderFinish(
      "✅ Gracz dodany"
    );


  } catch (err) {

    status.textContent =
      err && err.message
        ? err.message
        : "Nie udało się dodać gracza.";

    await runtimeLoaderFinish(
      "❌ Dodawanie nieudane"
    );
  } finally {
    criticalOperationFinish();
  }
}

async function deleteAdminPlayer(
  nick
) {

  const token =
    adminToken();

  const status =
    el("admin-players-status");


  const first =
    window.confirm(
      `Czy na pewno chcesz usunąć gracza "${nick}"?`
    );


  if (!first) {
    return;
  }


  const second =
    window.prompt(
      `UWAGA!\n\n` +
      `Usunięcie gracza "${nick}" usunie jego bieżącą historię z tabeli.\n\n` +
      `Aby potwierdzić, wpisz dokładnie nick gracza:`
    );


  if (
    second === null
  ) {
    return;
  }


  if (
    second.trim()
      .toLocaleLowerCase(
        "pl-PL"
      ) !==
    nick.trim()
      .toLocaleLowerCase(
        "pl-PL"
      )
  ) {

    status.textContent =
      "Usuwanie anulowane — nick potwierdzający jest nieprawidłowy.";

    return;
  }


  status.textContent =
    `Usuwanie gracza ${nick}...`;

  adminLoaderTexts(
    "playerDelete"
  );

  criticalOperationStart(
    "🗑 Usuwam gracza…",
    "Usuwam bieżące dane gracza, konto i aktualizuję snapshot."
  );

  try {

    await confirmedAdminMutationPost(
      "adminDeletePlayer",
      {
        action:"adminDeletePlayer",
        token,
        nick,
        confirmationNick:second.trim()
      },
      {token}
    );


    status.textContent =
      `✅ Usunięto gracza ${nick}.`;


    await loadAdminPlayers();
    await loadAccountAdminPermissions();

    await loadAdminPaymentsStatus();

    await runtimeLoaderFinish(
      "✅ Gracz usunięty"
    );


  } catch (err) {

    status.textContent =
      err && err.message
        ? err.message
        : "Nie udało się usunąć gracza.";

    await runtimeLoaderFinish(
      "❌ Usuwanie nieudane"
    );
  } finally {
    criticalOperationFinish();
  }
}


async function renameAdminPlayer(
  oldNick
) {
  const status =
    el("admin-players-status");

  const proposed =
    window.prompt(
      `Zmiana nicku gracza\n\nAktualny nick: ${oldNick}\n\nPodaj nowy nick:`,
      oldNick
    );

  if (proposed === null) {
    return;
  }

  const newNick =
    String(proposed || "").trim();

  if (!newNick) {
    if (status) {
      status.textContent =
        "Podaj nowy nick gracza.";
    }
    return;
  }

  if (
    newNick.toLocaleLowerCase("pl-PL") ===
    String(oldNick || "")
      .trim()
      .toLocaleLowerCase("pl-PL")
  ) {
    if (status) {
      status.textContent =
        "Nowy nick jest taki sam jak obecny.";
    }
    return;
  }

  if (
    !window.confirm(
      `Zmienić nick "${oldNick}" → "${newNick}"?\n\n` +
      `Konto, hasło, aktywne sesje, bieżący fundusz i buildy zostaną zachowane.`
    )
  ) {
    return;
  }

  if (status) {
    status.textContent =
      `Zmieniam nick ${oldNick} → ${newNick}...`;
  }

  criticalOperationStart(
    "✏️ Zmieniam nick gracza…",
    "Migruję konto, sesje i bieżące dane gracza."
  );

  try {
    await adminPostAction(
      "adminRenamePlayer",
      {
        oldNick,
        newNick
      }
    );

    accountAdminPlayersCacheAt = 0;
    invalidateAppCache("payments");
    invalidateAppCache("builds");

    await Promise.allSettled([
      loadAdminPlayers(),
      loadAccountAdminPermissions({force:true}),
      loadAdminPaymentsStatus(),
      loadPayments({background:true})
    ]);

    if (status) {
      status.textContent =
        `✅ Zmieniono nick ${oldNick} → ${newNick}.`;
    }

    await runtimeLoaderFinish(
      "✅ Nick zmieniony"
    );
  } catch (err) {
    if (status) {
      status.textContent =
        err && err.message
          ? err.message
          : "Nie udało się zmienić nicku.";
    }

    await runtimeLoaderFinish(
      "❌ Zmiana nicku nieudana"
    );
  } finally {
    criticalOperationFinish();
  }
}


function adminReportDate(value) {

  const match =
    /^(\d{4})-(\d{2})-(\d{2})$/
      .exec(String(value || ""));

  if (!match) {
    return String(value || "");
  }

  return (
    match[3] +
    "." +
    match[2] +
    "." +
    match[1]
  );
}


function adminReportAmount(value) {

  const number =
    Number(value);

  if (!Number.isFinite(number)) {
    return "0";
  }

  const rounded =
    Math.round(number);

  const formatted =
    Math.abs(rounded)
      .toLocaleString(
        "pl-PL",
        {
          maximumFractionDigits: 0
        }
      );

  if (number > 0) {
    return "+" + formatted;
  }

  if (number < 0) {
    return "-" + formatted;
  }

  return "0";
}


function adminReportNick(value) {

  const nick =
    String(value || "");

  const width = 22;

  if (nick.length >= width) {
    return nick.slice(0,width);
  }

  return (
    nick +
    " ".repeat(
      width - nick.length
    )
  );
}


function buildAdminDailyReport(payload) {

  const players =
    Array.isArray(
      payload &&
      payload.players
    )
      ? payload.players
      : [];

  const date =
    adminReportDate(
      payload &&
      payload.saldoDate
    );

  const rows =
    players
      .map(
        player =>
          adminReportNick(
            player.nick
          ) +
          adminReportAmount(
            player.saldo
          )
      )
      .join("\n");

  return (
`📊 Dzienne podsumowanie wpłat — ${date}

🔴 wartość ujemna — dług do nadrobienia
🟢 0 — wszystko na bieżąco
🔵 wartość dodatnia — wkład w firmę

Każdego dnia naliczany jest wymóg ${companyMoney(payload&&payload.paymentDailyMinimum||2000)} zł.
Nadpłata przechodzi na kolejne dni i jednocześnie stanowi wkład w firmę.

🏢 Spółka bez progu wejścia: każdy otrzymuje minimum 160 zł. Dodatnia suma wkładu z wpłat, Funduszu i Wysypiska AI daje udział w pozostałej puli pensji.

\`\`\`
${rows}
\`\`\`

🔎 MenelWars Tools
https://roq665.github.io/Menelwars-Tools/
(Hasło do wpłat: 6N4X38)

Dziękuję wszystkim za regularne wpłaty i dodatkowe wsparcie. ❤️`
  );
}


async function copyAdminDailyReport() {

  const status =
    el(
      "admin-copy-daily-report-status"
    );

  if (!adminPaymentsSnapshot) {

    if (status) {
      status.textContent =
        "Najpierw pobierz dane wpłat.";
    }

    return;
  }

  const report =
    buildAdminDailyReport(
      adminPaymentsSnapshot
    );

  try {

    await navigator.clipboard.writeText(
      report
    );

    if (status) {

      status.textContent =
        "✅ Raport skopiowany do schowka.";

      setTimeout(
        () => {
          if (status) {
            status.textContent = "";
          }
        },
        2000
      );
    }

  } catch (err) {

    if (status) {
      status.textContent =
        "Nie udało się skopiować raportu.";
    }
  }
}


function companyMoney(value) {

  return Number(value || 0)
    .toLocaleString(
      "pl-PL",
      {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
      }
    );
}


function companyPlan(
  payload,
  income
) {
  const players=
    Array.isArray(payload&&payload.players)
      ? payload.players
      : [];

  const rows=players
    .filter(p=>Number(p.share)>0 || Number(p.salary)>0)
    .sort((a,b)=>Number(b.contribution||0)-Number(a.contribution||0));

  return {
    income:Number(payload.companyIncome ?? income)||0,
    salaryBudget:Number(payload.salaryBudget)||0,
    developmentBudget:Number(payload.developmentBudget)||0,
    actualSalaryTotal:Number(payload.actualPayoutTotal)||0,
    waivedToFund:Number(payload.waivedToFund)||0,
    roundingToFund:Number(payload.roundingToFund)||0,
    rows
  };
}

function renderAdminCompanyPlan(
  payload =
    adminPaymentsSnapshot
) {

  const result =
    el(
      "admin-company-result"
    );

  const input =
    el(
      "admin-company-income"
    );

  if (
    !result ||
    !input ||
    !payload
  ) {
    return;
  }

  const income =
    Math.max(
      0,
      Number(
        payload.companyIncome ??
        String(
          input.value || ""
        )
          .replace(/\s+/g, "")
          .replace(",", ".")
      ) || 0
    );

  input.value =
    String(income);

  const aiDumpPointValueInput=el("admin-ai-dump-point-value");
  if(aiDumpPointValueInput)aiDumpPointValueInput.value=String(Number(payload.aiDumpPointValue)||0);

  const plan =
    companyPlan(
      payload,
      income
    );
  const canManageSalaryWaivers=Boolean(cachedAccountStatus?.admin&&Number(cachedAccountStatus.adminTier)>=2);

  const totalContribution =
    (Array.isArray(payload.players)
      ? payload.players
      : []
    ).reduce(
      (sum, player) =>
        sum +
        Math.max(
          0,
          Number(
            player.contribution
          ) || 0
        ),
      0
    );

  const preparedRows = plan.rows.map(player => {
    const proposed = Math.max(0, Number(player.payoutSalary) || 0);
    const activeExists = Boolean(player.activePlanExists);
    const active = activeExists
      ? Math.max(0, Number(player.activePayoutSalary) || 0)
      : null;
    const requestedWaiver = Boolean(
      player.requestedSalaryWaived ?? player.salaryWaived
    );
    const activeWaiver = Boolean(player.activeSalaryWaived);
    const waiverPending = Boolean(player.waiverPending);
    const salaryChanged =
      !activeExists || active === null || Math.abs(active - proposed) > 0.009;
    // Tabela "Co ustawić w MenelWars" ma pokazywać wyłącznie
    // realną zmianę, którą Admin musi wykonać w grze.
    //
    // player.planPending może być true także wtedy, gdy zmieniła się
    // pełna należna / kwota Funduszu, ale wypłata w grze pozostaje
    // identyczna (np. aktywne zrzeczenie: 160 zł -> 160 zł).
    // Taki gracz powinien mieć "ZOSTAW", nie "USTAW".
    const needsAction =
      salaryChanged || waiverPending;

    return {
      player, proposed, activeExists, active, requestedWaiver,
      activeWaiver, waiverPending, needsAction
    };
  });

  const anyNeedsAction = preparedRows.some(row => row.needsAction);

  const salarySort = (a, b) =>
    (b.proposed - a.proposed) ||
    String(a.player.nick || "").localeCompare(
      String(b.player.nick || ""), "pl", { sensitivity: "base" }
    );

  const orderedRows = anyNeedsAction
    ? [
        ...preparedRows.filter(row => row.needsAction).sort(salarySort),
        ...preparedRows.filter(row => !row.needsAction).sort(salarySort)
      ]
    : [...preparedRows].sort(salarySort);

  const renderSalaryRow = row => {
    const {
      player, proposed, activeExists, active, requestedWaiver,
      activeWaiver, waiverPending, needsAction
    } = row;

    let waiverHtml = "";
    if (requestedWaiver && waiverPending) {
      waiverHtml = `<span class="admin-company-waiver pending">💚 Zrzeczenie od kolejnego</span>`;
    } else if (!requestedWaiver && waiverPending && activeWaiver) {
      waiverHtml = `<span class="admin-company-waiver pending-off">↩️ Zrzeczenie wycofane</span>`;
    } else if (requestedWaiver) {
      waiverHtml = `<span class="admin-company-waiver active">💚 Zrzeczenie aktywne</span>`;
    }

    const instruction = needsAction
      ? `<div class="admin-company-instruction change${requestedWaiver && waiverPending ? " waiver-change" : ""}">
           <span>${requestedWaiver && waiverPending ? "🔴 ZRZECZENIE · USTAW" : "🟡 USTAW"}</span>
           <strong>${companyMoney(proposed)} zł</strong>
         </div>`
      : `<div class="admin-company-instruction keep">
           <span>🟢 ZOSTAW</span>
           <strong>${companyMoney(proposed)} zł</strong>
         </div>`;

    return `
      <div class="admin-company-salary-row ${needsAction ? "needs-change" : "no-change"}">
        <div class="admin-company-salary-player">
          <div class="admin-company-player-name">
            <strong>${escapeHtml(player.nick)}</strong>
            ${waiverHtml}
          </div>
          <div class="muted">
            Wkład: ${companyMoney(player.contribution)} zł
            · należna: ${companyMoney(player.salary)} zł
            · udział: ${(Number(player.share)*100).toFixed(2).replace(".",",")}%
          </div>
          <div class="admin-company-current-salary">
            ${activeExists
              ? `Aktualnie ustawione: <strong>${companyMoney(active)} zł</strong>${needsAction ? ` → docelowo: <strong>${companyMoney(proposed)} zł</strong>` : ""}`
              : `<strong>Brak potwierdzonego poprzedniego planu.</strong>`}
          </div>
          ${requestedWaiver
            ? `<div class="muted">Pełna należna: ${companyMoney(player.fullGameSalary)} zł · do Funduszu: ${companyMoney(player.waivedAmount)} zł</div>`
            : ""}
          ${canManageSalaryWaivers ? `
            <button
              type="button"
              class="company-admin-waiver-btn ${requestedWaiver ? "is-waived" : ""}"
              data-company-waiver-nick="${escapeHtml(player.nick)}"
              data-company-waiver-next="${requestedWaiver ? "0" : "1"}">
              ${requestedWaiver ? "↩️ Przywróć pełną pensję" : "💚 Ustaw zrzeczenie pensji"}
            </button>` : ""}
        </div>
        ${instruction}
      </div>`;
  };

  let rowsHtml = "";
  if (!orderedRows.length) {
    rowsHtml = `<div class="empty">Brak graczy w planie pensji.</div>`;
  } else if (anyNeedsAction) {
    const changed = orderedRows.filter(row => row.needsAction);
    const correct = orderedRows.filter(row => !row.needsAction);
    rowsHtml = `
      <div class="admin-company-salary-section change-section">
        <div class="admin-company-salary-section-head">
          <strong>🔶 DO ZMIANY</strong><span>${changed.length} ${changed.length === 1 ? "osoba" : "osób"}</span>
        </div>
        ${changed.map(renderSalaryRow).join("")}
      </div>
      ${correct.length ? `
        <div class="admin-company-salary-section correct-section">
          <div class="admin-company-salary-section-head">
            <strong>✅ POPRAWNE</strong><span>${correct.length} ${correct.length === 1 ? "osoba" : "osób"}</span>
          </div>
          ${correct.map(renderSalaryRow).join("")}
        </div>` : ""}`;
  } else {
    rowsHtml = orderedRows.map(renderSalaryRow).join("");
  }

  result.innerHTML = `
    <div style="
      display:grid;
      grid-template-columns:repeat(auto-fit,minmax(135px,1fr));
      gap:6px;
      margin-bottom:8px;
    ">
      <div style="
        padding:8px;
        border:1px solid #d8c7aa;
        border-radius:7px;
        background:#fffdf8;
      ">
        <div class="muted">
          Łączny wkład
        </div>
        <strong>
          ${companyMoney(
            totalContribution
          )} zł
        </strong>
      </div>

      <div style="
        padding:8px;
        border:1px solid #d8c7aa;
        border-radius:7px;
        background:#fffdf8;
      ">
        <div class="muted">
          Kwalifikowani
        </div>
        <strong>
          ${plan.rows.length}
        </strong>
      </div>

      <div style="
        padding:8px;
        border:1px solid #d8c7aa;
        border-radius:7px;
        background:#fffdf8;
      ">
        <div class="muted">
          Budżet pensji 50%
        </div>
        <strong>
          ${companyMoney(
            plan.salaryBudget
          )} zł
        </strong>
      </div>

      <div style="
        padding:8px;
        border:1px solid #d8c7aa;
        border-radius:7px;
        background:#fffdf8;
      ">
        <div class="muted">
          Do wypłaty
        </div>
        <strong>
          ${companyMoney(
            plan.actualSalaryTotal
          )} zł
        </strong>
      </div>

      <div style="
        padding:8px;
        border:1px solid #d8c7aa;
        border-radius:7px;
        background:#fffdf8;
      ">
        <div class="muted">
          Rozwój 50%
        </div>
        <strong>
          ${companyMoney(
            plan.developmentBudget
          )} zł
        </strong>
      </div>
    </div>

    <div class="muted" style="margin-bottom:6px">
      Bez progu wejścia. Każdy dostaje najpierw
      <b>${COMPANY_BASE_SALARY} zł</b>,
      a pozostała część 50% dochodu jest
      dzielona według wagi <b>dodatni łączny wkład<sup>0,8</sup></b>. Wkład to suma salda wpłat, Funduszu i Wysypiska AI. Przy zerowym lub ujemnym łącznym wkładzie pensja wynosi 160 zł.
      Pensję do gry zawsze ucinamy do pełnych złotych.
    </div>

    <div class="admin-company-salary-guide">
      <strong>🎮 Co ustawić w MenelWars</strong>
      <span>
        🟡 USTAW = wartość różni się od ostatnio potwierdzonego planu.
        🟢 ZOSTAW = w grze powinna już być prawidłowa wartość.
      </span>
    </div>

    ${canManageSalaryWaivers ? `
      <div class="company-admin-waiver-help">
        <strong>🛠 Administrator T2</strong>
        <span>Możesz ustawić lub wycofać zrzeczenie w imieniu gracza, który Cię o to poprosił. Zmiana trafi do proponowanego planu pensji.</span>
      </div>
      <div id="admin-company-waiver-manager-status" class="submit-status"></div>` : ""}

    ${rowsHtml}
  `;

  if(canManageSalaryWaivers){
    result.querySelectorAll("[data-company-waiver-nick]").forEach(button=>{
      button.addEventListener("click",async()=>{
        const nick=String(button.dataset.companyWaiverNick||"").trim();
        const waived=button.dataset.companyWaiverNext==="1";
        const status=el("admin-company-waiver-manager-status");
        if(!nick)return;
        const question=waived
          ? `Ustawić zrzeczenie pensji graczowi ${nick}?\n\nZrób to tylko na jego prośbę.`
          : `Przywrócić pełną pensję graczowi ${nick}?`;
        if(!window.confirm(question))return;
        setActionLoading(button,status,waived?`Ustawiam zrzeczenie dla ${nick}...`:`Przywracam pensję dla ${nick}...`);
        try{
          await adminPostAction("adminSetPlayerSalaryWaiver",{nick,waived});
          if(status)status.textContent=waived
            ? `✅ ${nick}: zapisano zrzeczenie pensji w proponowanym planie.`
            : `✅ ${nick}: przywrócono pełną pensję w proponowanym planie.`;
          await loadAdminPaymentsStatus();
          await loadPayments({background:true,force:true});
          await runtimeLoaderFinish("✅ Zrzeczenie pensji zaktualizowane");
        }catch(err){
          if(status)status.textContent=err?.message||"Nie udało się zmienić zrzeczenia pensji.";
          await runtimeLoaderFinish("❌ Aktualizacja nieudana");
        }finally{
          clearActionLoading(button);
        }
      });
    });
  }

  const activeStatus=el("admin-company-active-plan-status");

  if (activeStatus) {
    if (payload.hasActivePlan && Number(payload.activePlanEffectiveFrom)) {
      const activeDate=new Date(Number(payload.activePlanEffectiveFrom));

      activeStatus.innerHTML=
        `<strong>🟢 Aktywny plan:</strong> ${escapeHtml(activeDate.toLocaleString("pl-PL"))}` +
        (payload.proposalChanged
          ? ` · <strong>🟡 obecne wyliczenia oczekują na ustawienie w grze</strong>`
          : ` · aktualne wyliczenia są zgodne z planem`);
    } else {
      activeStatus.innerHTML=
        `<strong>🔴 Brak aktywnego planu.</strong> Ustaw pokazane pensje w MenelWars i potwierdź je przed najbliższą wypłatą o 03:00.`;
    }
  }
}

async function loadAdminPaymentsStatus() {

  const token =
    adminToken();

  if (!token) {
    showAdminLogin();
    return;
  }

  const box =
    el("admin-payments-status-box");

  if (!box) {
    return;
  }

  box.innerHTML = `
    <div class="muted">
      Pobieranie statusu wpłat...
    </div>
  `;

  try {

    const payload = await cloudflareApi("/admin/payments",{
      token:await cloudflareEnsureSession()
    });

    if (
      !payload ||
      !payload.ok
    ) {

      if (
        payload &&
        String(payload.error || "")
          .toLowerCase()
          .includes("brak dostępu")
      ) {

        setAdminToken("");

        showAdminLogin(
          "Sesja administratora wygasła."
        );

        return;
      }

      throw new Error(
        payload && payload.error
          ? payload.error
          : "Nie udało się pobrać statusu wpłat."
      );
    }

    adminPaymentsSnapshot =
      payload;

    adminModuleAttentionGlobal.companyChanges=(!payload.hasActivePlan||payload.proposalChanged)?1:0;
    experimentalUiRefreshAttention();

    const dailyMinimumInput=el("admin-payments-daily-minimum");
    if(dailyMinimumInput)dailyMinimumInput.value=String(Number(payload.paymentDailyMinimum)||2000);
    const aiDailyMinimumInput=el("admin-ai-dump-daily-minimum");
    if(aiDailyMinimumInput)aiDailyMinimumInput.value=String(payload.aiDump?.dailyMinimum ?? 20);
renderAdminCompanyPlan(
      payload
    );

    const writeProtection =
      payload.writeProtection || {blocked:false};

    const writeBlocked =
      Boolean(writeProtection.blocked);

    const saveButton = el("admin-payments-preview");
    if (saveButton) {
      saveButton.disabled = writeBlocked;
      saveButton.textContent = writeBlocked
        ? "🌙 Aktualizacja zablokowana do 04:00"
        : "🔎 Sprawdź i zapisz ranking";
    }

    box.innerHTML = `

      <div class="admin-snapshot-meta">
        <span>💾 Wpłaty: ${escapeHtml(formatAdminDate(payload.snapshotUpdatedAtDisplay || payload.lastClose))}</span>
        <span>🟢 Fundusz: ${escapeHtml(formatAdminDate(payload.fundSnapshotUpdatedAtDisplay))}</span>
      </div>

      <div style="
        display:grid;
        grid-template-columns:repeat(auto-fit,minmax(150px,1fr));
        gap:8px;
      ">

        <div style="
          padding:10px;
          border:1px solid #d8c7aa;
          border-radius:8px;
          background:#fffdf8;
        ">
          <div class="muted">
            Snapshot rankingu do
          </div>

          <strong>
            ${escapeHtml(
              formatAdminDate(
                payload.saldoDate
              )
            )}
          </strong>
        </div>


        <div style="
          padding:10px;
          border:1px solid #d8c7aa;
          border-radius:8px;
          background:#fffdf8;
        ">
          <div class="muted">
            Ostatnia aktualizacja
          </div>

          <strong>
            ${escapeHtml(
              formatAdminDate(
                payload.lastClose
              )
            )}
          </strong>
        </div>


        <div style="
          padding:10px;
          border:1px solid #d8c7aa;
          border-radius:8px;
          background:#fffdf8;
        ">
          <div class="muted">
            Graczy w tabeli
          </div>

          <strong>
            ${Number(payload.count) || 0}
          </strong>
        </div>

      </div>

      ${
        writeBlocked
          ? `
              <div style="
                margin-top:10px;
                padding:10px;
                border:1px solid #e0b766;
                border-radius:8px;
                background:#fff8e7;
              ">

                <strong>
                  🌙 Okres ochronny 00:00–04:00
                </strong>

                <div
                  class="muted"
                  style="margin-top:4px"
                >
                  Możesz sprawdzać raporty,
                  ale wprowadzanie danych
                  będzie zablokowane do 04:00.
                </div>

              </div>
            `
          : `
              <div style="
                margin-top:10px;
                padding:10px;
                border:1px solid #bad7ba;
                border-radius:8px;
                background:#eef7ee;
              ">

                <strong>
                  ✅ Wprowadzanie danych dostępne
                </strong>

              </div>
            `
      }
    `;

  } catch (err) {

    box.innerHTML = `
      <div style="
        padding:10px;
        border:1px solid #e3b2b2;
        border-radius:8px;
        background:#fff1f1;
      ">
        ${escapeHtml(
          err && err.message
            ? err.message
            : "Nie udało się pobrać statusu wpłat."
        )}
      </div>
    `;
  }
}

function paymentPreviewMoney(value) {
  return Number(value).toLocaleString(
    "pl-PL",
    {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }
  );
}


function renderAdminPaymentsPreview(payload) {

  const result = el("admin-payments-preview-result");
  const importButton = el("admin-payments-import");
  const players = Array.isArray(payload.players) ? payload.players : [];
  const errors = Array.isArray(payload.errors) ? payload.errors : [];
  const warnings = Array.isArray(payload.warnings) ? payload.warnings : [];

  if (importButton) {
    importButton.hidden = !payload.canWrite;
    importButton.disabled = false;
  }

  const summary = `
    <div class="panel" style="margin-bottom:10px">
      <div class="panel-body">
        <b>${payload.mode === "initialize" ? "🧭 Pierwszy snapshot" : "✅ Rozliczenie do zapisania"}</b><br>
        Stan rankingu: <b>${escapeHtml(formatAdminDate(payload.closeDate))}</b><br>
        Aktywni w rosterze: <b>${Number(payload.rosterCount)||0}</b> ·
        znalezieni: <b>${Number(payload.matchedCount)||0}</b> ·
        zignorowani spoza gangu: <b>${Number(payload.ignoredCount)||0}</b>
      </div>
    </div>`;

  const messages = [
    ...errors.map(x => `<div style="color:#9b2d2d;margin:4px 0">❌ ${escapeHtml(x)}</div>`),
    ...warnings.map(x => `<div style="color:#8a6500;margin:4px 0">⚠️ ${escapeHtml(x)}</div>`)
  ].join("");

  const rows = players.map(player => {
    const baseline = player.status === "baseline";
    const waiting = player.status === "waiting_baseline";
    const bad = player.status === "error";
    const bg = bad ? "#fff1f1" : waiting ? "#f3f3f3" : baseline ? "#eef4ff" : "#eef7ee";
    const border = bad ? "#e3b2b2" : waiting ? "#c8c8c8" : baseline ? "#b7c8e8" : "#bad7ba";

    return `
      <div style="border:1px solid ${border};background:${bg};border-radius:8px;padding:8px;margin-bottom:6px">
        <div style="display:flex;justify-content:space-between;gap:8px"><strong>${escapeHtml(player.nick)}</strong><strong>${paymentPreviewMoney(player.newBalance)} zł</strong></div>
        <div class="muted" style="margin-top:3px">
          ${baseline ? "Pierwszy odczyt · delta 0 zł" : waiting ? "Oczekiwanie na pierwszy odczyt" : `Nowe wpłaty: +${paymentPreviewMoney(player.delta)} zł · Obowiązek: -${paymentPreviewMoney(player.obligation)} zł (${Number(player.chargedDays)||0} dni)${Number(player.repairCredit) > 0 ? ` · Korekta karencji: +${paymentPreviewMoney(player.repairCredit)} zł` : ""}`}
        </div>
        ${player.previousTotal != null ? `<div class="muted">Suma: ${paymentPreviewMoney(player.previousTotal)} → ${paymentPreviewMoney(player.currentTotal)} zł · wpłaty: ${Number(player.previousCount)||0} → ${Number(player.currentCount)||0}</div>` : ""}
      </div>`;
  }).join("");

  result.innerHTML = summary + messages + rows;
}


async function previewAdminPayments() {
  // v20.70 — jedno kliknięcie: walidacja i zapis są atomowe po stronie backendu.
  return importAdminPayments();
}
async function importAdminPayments() {
  const token = adminToken();

  if (!token) {
    showAdminLogin();
    return;
  }

  const report = el("admin-payments-report").value.trim();
  const status = el("admin-payments-preview-status");
  const resultBox = el("admin-payments-preview-result");
  const button = el("admin-payments-preview");

  if (!report) {
    status.textContent = "Wklej pełny ranking łącznych wpłat.";
    return;
  }

  const writeProtection =
    adminPaymentsSnapshot && adminPaymentsSnapshot.writeProtection
      ? adminPaymentsSnapshot.writeProtection
      : null;

  if (writeProtection && writeProtection.blocked) {
    status.textContent =
      "🌙 Aktualizacja Wpłat jest zablokowana od 00:00 do 04:00. Spółka korzysta z ostatniego snapshotu.";
    return;
  }

  const nonce = makeNonce();
  button.disabled = true;
  status.textContent = "Sprawdzanie i zapisywanie danych...";
  if (resultBox) resultBox.innerHTML = "";

  criticalOperationStart(
    "💰 Aktualizuję Ranking wpłat…",
    "Sprawdzam raport, zapisuję dane i tworzę nowy snapshot."
  );

  try {
    const payload = await cloudflareApi("/admin/payments/import",{
      method:"POST",
      token:await cloudflareEnsureSession(),
      body:{report,requestId:nonce}
    });

    if (!payload.ok) {
      if (payload.preview) {
        renderAdminPaymentsPreview(payload.preview);
      }
      throw new Error(payload.error || "Raport zawiera błędy i nie został zapisany.");
    }

    if (payload.preview) {
      renderAdminPaymentsPreview(payload.preview);
    }

    let message = `✅ ${payload.message || "Dane zostały zapisane."}`;

    if (payload.paymentsSnapshot) {
      message += `\n💾 Nowy snapshot: ${formatAdminDate(payload.paymentsSnapshot.updatedAtDisplay || payload.paymentsSnapshot.updatedAt)}`;
    }

    if (
      payload.fundSettlement &&
      Number(payload.fundSettlement.payoutCount) > 0
    ) {
      message +=
        "\n\n💚 Rozliczono wypłaty Spółki: " +
        Number(payload.fundSettlement.payoutCount) +
        "\nDo Funduszu: " +
        (Number(payload.fundSettlement.totalFund) || 0).toLocaleString("pl-PL",{minimumFractionDigits:2,maximumFractionDigits:2}) +
        " zł";
    }

    status.textContent = message;

    // Wszystkie widoki finansowe korzystają od tej chwili
    // z nowego snapshotu.
    invalidateAppCache("gang-finance");

    await Promise.allSettled([
      loadAdminPaymentsStatus(),
      loadPayments({background:true,force:true}),
      loadAdminDashboardStatus()
    ]);

    el("admin-payments-report").value = "";

  } catch (err) {
    status.textContent =
      err && err.message
        ? `❌ ${err.message}`
        : "❌ Nie udało się wprowadzić danych.";
  } finally {
    criticalOperationFinish();

    // Status może po operacji ustawić blokadę nocną albo ponownie odblokować.
    if (!(adminPaymentsSnapshot && adminPaymentsSnapshot.writeProtection && adminPaymentsSnapshot.writeProtection.blocked)) {
      button.disabled = false;
    }
  }
}

function renderAdminAiDumpPreview(payload) {
  const result=el("admin-ai-dump-result");
  if(!result)return;
  const players=Array.isArray(payload&&payload.players)?payload.players:[];
  const errors=Array.isArray(payload&&payload.errors)?payload.errors:[];
  const warnings=Array.isArray(payload&&payload.warnings)?payload.warnings:[];
  const summary=`<div class="panel" style="margin-bottom:10px"><div class="panel-body">
    <b>♻️ Rozliczenie Wysypiska All Inclusive</b><br>
    Stan rankingu: <b>${escapeHtml(formatAdminDate(payload.closeDate))}</b> · minimum: <b>${Number(payload.dailyMinimum)} pkt/dzień</b><br>
    Gracze: <b>${Number(payload.rosterCount)||0}</b> · znalezieni: <b>${Number(payload.matchedCount)||0}</b>
  </div></div>`;
  const messages=[
    ...errors.map(message=>`<div style="color:#9b2d2d;margin:4px 0">❌ ${escapeHtml(message)}</div>`),
    ...warnings.map(message=>`<div style="color:#8a6500;margin:4px 0">⚠️ ${escapeHtml(message)}</div>`)
  ].join("");
  const rows=players.map(player=>{
    const balance=Number(player.newBalance)||0,bad=player.status==="error";
    return `<div style="border:1px solid ${bad?"#e3b2b2":"#bad7ba"};background:${bad?"#fff1f1":"#eef7ee"};border-radius:8px;padding:8px;margin-bottom:6px">
      <div style="display:flex;justify-content:space-between;gap:8px"><strong>${escapeHtml(player.nick)}</strong><strong>${balance>0?"+":""}${formatSaldo(balance)} pkt</strong></div>
      <div class="muted">${player.status==="missing"||player.status==="waiting_zero"?"Brak w rankingu · przyjęto 0 nowych punktów · ":"Nowe punkty: +"+formatSaldo(player.delta)+" · "}obowiązek: -${formatSaldo(player.obligation)} (${Number(player.chargedDays)||0} dni)</div>
      ${player.previousTotal!=null&&player.currentTotal!=null?`<div class="muted">Historycznie: ${formatSaldo(player.previousTotal)} → ${formatSaldo(player.currentTotal)} pkt</div>`:""}
    </div>`;
  }).join("");
  result.innerHTML=summary+messages+rows;
}

async function importAdminAiDump() {
  const report=el("admin-ai-dump-report")?.value.trim()||"",status=el("admin-ai-dump-status"),button=el("admin-ai-dump-save");
  if(!report){if(status)status.textContent="Wklej pełny ranking Historycznie.";return;}
  if(button)button.disabled=true;
  if(status)status.textContent="Sprawdzanie i zapisywanie rankingu...";
  try {
    const token=await cloudflareEnsureSession(),requestId=makeNonce();
    const save=()=>cloudflareApi("/admin/ai-dump/import",{method:"POST",token,body:{report,requestId}});
    let payload;
    try {
      payload=await save();
    } catch(error) {
      if(!/failed to fetch|network|abort/i.test(String(error&&error.message||"")))throw error;
      await new Promise(resolve=>setTimeout(resolve,500));
      payload=await save();
    }
    if(payload.preview)renderAdminAiDumpPreview(payload.preview);
    if(status)status.textContent=`✅ ${payload.message||"Ranking został zapisany."}`;
    if(el("admin-ai-dump-report"))el("admin-ai-dump-report").value="";
    invalidateAppCache("gang-finance");
    await Promise.allSettled([loadAdminPaymentsStatus(),loadPayments({background:true,force:true})]);
  } catch(error) {
    if(error&&error.payload&&error.payload.preview)renderAdminAiDumpPreview(error.payload.preview);
    if(status)status.textContent=`❌ ${error&&error.message?error.message:"Nie udało się zapisać rankingu."}`;
  } finally {
    if(button)button.disabled=false;
  }
}

function setupAdmin() {

  el("admin-refresh")
    .addEventListener(
      "click",
      () => {
        invalidateAppCache("admin");
        closeAllAdminSections();

        withRuntimeLoader(
          () => Promise.allSettled([
            warmAdminData({force:true})
          ]),
          "🛠️ Odświeżam panel Admina...",
          ['🍺 Panel Admina robi dolewkę, już kończę...','🥫 Szukam ostatniej puszki z uprawnieniami...','🧹 Sprzątam kolejkę requestów...','🥴 Jeszcze tylko jedna rubryka...']
        );
      }
    );

  el("admin-builds-refresh")
    ?.addEventListener(
      "click",
      loadAdminBuilds
    );

  el("admin-payments-preview")
  .addEventListener(
    "click",
    previewAdminPayments
  );

  el("admin-payments-import")
  ?.addEventListener(
    "click",
    importAdminPayments
  );

  el("admin-ai-dump-save")
    ?.addEventListener("click",importAdminAiDump);

  el("admin-copy-daily-report")
    ?.addEventListener(
      "click",
      copyAdminDailyReport
    );

  el("admin-payments-daily-minimum")
    ?.addEventListener("change",async event=>{
      const input=event.target;
      const amount=Math.max(0,Number(String(input.value||"").replace(/\s+/g,"").replace(",","."))||0);
      input.disabled=true;
      try {
        const result=await adminPostAction("adminSetPaymentsDailyMinimum",{amount:String(amount)});
        await loadAdminPaymentsStatus();
        await runtimeLoaderFinish(`✅ Składka ${companyMoney(result.amount)} zł od ${formatAdminDate(result.effectiveFrom)}`);
      } catch(err) {
        const status=el("admin-status");
        if(status)status.textContent=err&&err.message?err.message:"Nie udało się zapisać dziennej składki.";
        await runtimeLoaderFinish("❌ Aktualizacja nieudana");
      } finally { input.disabled=false; }
    });

  el("admin-ai-dump-daily-minimum")
    ?.addEventListener("change",async event=>{
      const input=event.target,amount=Number(input.value);
      if(!Number.isSafeInteger(amount)||amount<0){
        const status=el("admin-status");if(status)status.textContent="Składka AI musi być nieujemną liczbą całkowitą punktów.";
        await loadAdminPaymentsStatus();return;
      }
      input.disabled=true;
      try {
        const result=await adminPostAction("adminSetAiDumpDailyMinimum",{amount});
        await loadAdminPaymentsStatus();
        await runtimeLoaderFinish(`✅ Składka AI ${result.amount} pkt od ${formatAdminDate(result.effectiveFrom)}`);
      } catch(err) {
        const status=el("admin-status");if(status)status.textContent=err?.message||"Nie udało się zapisać składki AI.";
        await runtimeLoaderFinish("❌ Aktualizacja nieudana");
      } finally { input.disabled=false; }
    });

  el("admin-company-income")
    ?.addEventListener(
      "change",
      async event => {

        const input =
          event.target;

        const income =
          Math.max(
            0,
            Number(
              String(
                input.value || ""
              )
                .replace(/\s+/g, "")
                .replace(",", ".")
            ) || 0
          );

        input.disabled = true;

        try {

          adminLoaderTexts(
            "company"
          );

          await adminPostAction(
            "adminSetCompanyIncome",
            {income:String(income)}
          );

          await loadAdminPaymentsStatus();

          await runtimeLoaderFinish(
            "✅ Spółka zaktualizowana"
          );

        } catch (err) {

          const status =
            el("admin-status");

          if (status) {
            status.textContent =
              err && err.message
                ? err.message
                : "Nie udało się zapisać dochodu spółki.";
          }

          await runtimeLoaderFinish(
            "❌ Aktualizacja nieudana"
          );

        } finally {
          input.disabled = false;
        }
      }
    );

  el("admin-ai-dump-point-value")
    ?.addEventListener("change",async event=>{
      const input=event.target;
      const pointValue=Math.max(0,Number(String(input.value||"").replace(/\s+/g,"").replace(",","."))||0);
      input.disabled=true;
      try {
        await adminPostAction("adminSetCompanyAiDumpRate",{pointValue:String(pointValue)});
        await loadAdminPaymentsStatus();
        await runtimeLoaderFinish("✅ Przelicznik AI zaktualizowany");
      } catch(err) {
        const status=el("admin-status");
        if(status)status.textContent=err&&err.message?err.message:"Nie udało się zapisać przelicznika AI.";
        await runtimeLoaderFinish("❌ Aktualizacja nieudana");
      } finally { input.disabled=false; }
    });

  el("admin-company-plan-activate")
    ?.addEventListener(
      "click",
      async event => {
        const button=event.currentTarget;
        const status=el("admin-company-plan-action-status");

        if (!window.confirm(
          "Potwierdzasz, że wszystkie pokazane pensje zostały już ustawione w MenelWars?\n\nOd tej chwili ten plan będzie rozliczany przy wypłatach o 03:00."
        )) return;

        setActionLoading(button,status,"Zapisywanie planu...");
        criticalOperationStart(
          "💰 Zapisuję plan pensji…",
          "Ustawiam potwierdzony plan jako źródło wypłaty o 03:00."
        );

        try {
          await adminPostAction(
            "adminActivateCompanySalaryPlan"
          );

          status.textContent=
            "✅ Plan ustawiony w grze został zapisany jako aktywny.";

          await Promise.allSettled([
            loadAdminPaymentsStatus(),
            loadPayments({background:true})
          ]);

          await runtimeLoaderFinish(
            "✅ Plan pensji aktywny"
          );
        } catch (err) {
          status.textContent=
            err&&err.message
              ? err.message
              : "Nie udało się aktywować planu pensji.";

          await runtimeLoaderFinish(
            "❌ Aktywacja nieudana"
          );
        } finally {
          criticalOperationFinish();
          clearActionLoading(button);
          loadAdminDashboardStatus().catch(()=>{});
        }
      }
    );


  el("admin-payments-refresh")
  .addEventListener(
    "click",
    loadAdminPaymentsStatus
  );

  el("admin-clear-all-reservations")
    ?.addEventListener(
      "click",
      async event => {
        if (!window.confirm(
          "Wyczyścić WSZYSTKIE aktywne rezerwacje receptur?"
        )) return;

        const button = event.currentTarget;
        const status = el("admin-gang-tools-status");

        setActionLoading(
          button,
          status,
          "Czyszczenie rezerwacji..."
        );

        try {
          adminLoaderTexts(
            "reservation"
          );

          await adminPostAction(
            "adminClearAllReservations"
          );

          status.textContent =
            "✅ Rezerwacje zostały wyczyszczone.";

          await loadAdminGangTools();
          await fetchApprovedRecipes({force:true});

          await runtimeLoaderFinish(
            "✅ Rezerwacje wyczyszczone"
          );
        } catch (err) {
          status.textContent =
            err.message || "Nie udało się wyczyścić rezerwacji.";

          await runtimeLoaderFinish(
            "❌ Czyszczenie nieudane"
          );
        } finally {
          clearActionLoading(button);
        }
      }
    );

  el("admin-goal-form")
    ?.addEventListener(
      "submit",
      async event => {
        event.preventDefault();

        const form = event.currentTarget;
        const button =
          form.querySelector('button[type="submit"]');
        const status =
          el("admin-goal-status");

        const current = Number(
          String(el("admin-goal-current").value || "")
            .replace(/\s+/g,"")
            .replace(",",".")
        );

        const target = Number(
          String(el("admin-goal-target").value || "")
            .replace(/\s+/g,"")
            .replace(",",".")
        );

        setActionLoading(
          button,
          status,
          "Zapisywanie celu..."
        );

        try {
          adminLoaderTexts(
            "goal"
          );

          await adminPostAction(
            "adminSaveGoal",
            {
              title:el("admin-goal-title").value.trim(),
              current,
              target,
              unit:el("admin-goal-unit").value.trim()
            }
          );

          status.textContent =
            "✅ Cel gangu zapisany.";

          // Odświeżamy dane już po pokazaniu użytkownikowi sukcesu.
          await Promise.allSettled([
            loadAdminGangTools(),
            loadPayments({background:true})
          ]);

          await runtimeLoaderFinish(
            "✅ Cel zapisany"
          );

        } catch (err) {
          status.textContent =
            err.message || "Nie udało się zapisać celu.";

          await runtimeLoaderFinish(
            "❌ Zapis celu nieudany"
          );
        } finally {
          clearActionLoading(button);
        }
      }
    );

  el("admin-goal-delete")
    ?.addEventListener(
      "click",
      async event => {
        if (!window.confirm("Usunąć aktywny cel gangu?")) return;

        const button = event.currentTarget;
        const status = el("admin-goal-status");

        setActionLoading(
          button,
          status,
          "Usuwanie celu..."
        );

        try {
          adminLoaderTexts(
            "goal"
          );

          await adminPostAction("adminDeleteGoal");

          status.textContent =
            "✅ Cel został usunięty.";

          await Promise.allSettled([
            loadAdminGangTools(),
            loadPayments({background:true})
          ]);

          await runtimeLoaderFinish(
            "✅ Cel usunięty"
          );

        } catch (err) {
          status.textContent =
            err.message || "Nie udało się usunąć celu.";

          await runtimeLoaderFinish(
            "❌ Usuwanie celu nieudane"
          );
        } finally {
          clearActionLoading(button);
        }
      }
    );

  el("admin-announcement-preview")?.addEventListener("click",()=>{
    const box=el("admin-announcement-preview-box"),text=el("admin-announcement-text")?.value.trim()||"Wpisz treść ogłoszenia, aby zobaczyć podgląd.";
    if(!box)return;box.hidden=false;box.innerHTML=`<strong>📌 Ważne ogłoszenie</strong><div style="margin-top:7px;white-space:pre-wrap">${escapeHtml(text)}</div><small class="muted" style="display:block;margin-top:8px">Taką treść gracz zobaczy w popupie i skróconą w powiadomieniu telefonu.</small>`;
  });

  el("admin-announcement-form")
    ?.addEventListener(
      "submit",
      async event => {
        event.preventDefault();

        const form = event.currentTarget;
        const button =
          form.querySelector('button[type="submit"]');
        const status =
          el("admin-gang-tools-status");

        const text =
          el("admin-announcement-text").value.trim();

        if (!text) {
          status.textContent =
            "Wpisz treść ogłoszenia.";
          return;
        }

        setActionLoading(
          button,
          status,
          "Dodawanie ogłoszenia..."
        );

        try {
          adminLoaderTexts(
            "announcement"
          );

          await adminPostAction(
            "adminAddAnnouncement",
            {
              text,
              important:
                el("admin-announcement-important").checked
            }
          );

          el("admin-announcement-text").value = "";
          el("admin-announcement-important").checked = false;

          status.textContent =
            "✅ Ogłoszenie dodane.";

          await Promise.allSettled([
            loadAdminGangTools(),
            loadPayments({background:true})
          ]);

          await runtimeLoaderFinish(
            "✅ Ogłoszenie dodane"
          );

        } catch (err) {
          status.textContent =
            err.message || "Nie udało się dodać ogłoszenia.";

          await runtimeLoaderFinish(
            "❌ Dodawanie nieudane"
          );
        } finally {
          clearActionLoading(button);
        }
      }
    );


  el("admin-player-add-form")
    ?.addEventListener(
      "submit",
      addAdminPlayer
    );

  el("admin-poll-create")
    ?.addEventListener(
      "click",
      async event => {
        const button =
          event.currentTarget;

        const status =
          el("admin-poll-status");

        const title =
          el("admin-poll-title")
            .value.trim();

        const question =
          el("admin-poll-question")
            .value.trim();

        const options =
          el("admin-poll-options")
            .value
            .split(/\r?\n/)
            .map(value =>
              value.trim()
            )
            .filter(Boolean);

        const endValue =
          el("admin-poll-end")
            .value;

        if (
          !title ||
          !question ||
          options.length < 2
        ) {
          status.textContent =
            "Podaj tytuł, pytanie i co najmniej 2 odpowiedzi.";
          return;
        }

        setActionLoading(
          button,
          status,
          "Tworzenie ankiety..."
        );

        try {
          adminLoaderTexts(
            "poll"
          );

          await adminPostAction(
            "adminCreateGangPoll",
            {
              title,
              question,
              options,
              endAt:
                endValue
                  ? new Date(
                      endValue
                    ).toISOString()
                  : ""
            }
          );

          status.textContent =
            "✅ Ankieta została utworzona.";

          el("admin-poll-title").value = "";
          el("admin-poll-question").value = "";
          el("admin-poll-options").value = "";
          el("admin-poll-end").value = "";

          invalidateGangPollsCache();

          await Promise.allSettled([
            fetchGangPollsPayload({force:true}),
            loadAdminPolls(),
            loadGangPolls()
          ]);

          await runtimeLoaderFinish(
            "✅ Ankieta utworzona"
          );

        } catch (err) {
          status.textContent =
            err.message ||
            "Nie udało się utworzyć ankiety.";

          await runtimeLoaderFinish(
            "❌ Tworzenie nieudane"
          );
        } finally {
          clearActionLoading(button);
        }
      }
    );


  el("admin-salary-player")
    ?.addEventListener(
      "change",
      refreshAdminAccountCodeStatus
    );


  el("admin-identity-revoke-all")
    ?.addEventListener(
      "click",
      async event => {
        const button =
          event.currentTarget;

        const select =
          el("admin-salary-player");

        const status =
          el("admin-identity-revoke-status");

        const nick =
          select && select.value
            ? select.value
            : "";

        if (!nick) {
          status.textContent =
            "Wybierz gracza.";
          return;
        }

        if (
          !window.confirm(
            `Wylogować ${nick} ze wszystkich sesji konta?`
          )
        ) {
          return;
        }

        setActionLoading(
          button,
          status,
          "Wylogowywanie sesji..."
        );

        criticalOperationStart(
          "🚫 Wylogowuję sesje gracza…",
          "Unieważniam aktywne sesje i czekam na potwierdzenie serwera."
        );

        try {
          await confirmedAdminMutationPost(
            "accountAdminLogoutAll",
            {
              action:
                "accountAdminLogoutAll",
              sessionToken:
                playerAccountSessionToken(),
              nick
            },
            {token:playerAccountSessionToken()}
          );

          status.textContent =
            `✅ Wylogowano wszystkie sesje konta ${nick}.`;

          // Odświeżamy źródło danych dropdownu i liczbę sesji.
          await loadAccountAdminPermissions();

          await runtimeLoaderFinish(
            "✅ Sesje wylogowane"
          );

        } catch (err) {
          status.textContent =
            err.message ||
            "Nie udało się wylogować sesji.";

          await runtimeLoaderFinish(
            "❌ Wylogowanie nieudane"
          );
        } finally {
          criticalOperationFinish();
          clearActionLoading(button);
        }
      }
    );


  el("admin-salary-generate-code")
    ?.addEventListener(
      "click",
      async event => {
        const button = event.currentTarget;
        const select = el("admin-salary-player");
        const resultBox = el("admin-salary-code-result");
        const nick = select && select.value ? select.value : "";

        if (!nick) {
          resultBox.hidden = false;
          resultBox.textContent = "Brak gracza do wygenerowania kodu.";
          return;
        }

        button.disabled = true;
        button.textContent = "⏳ Generowanie...";

        try {
          const result = await adminPostAction(
            "adminGenerateSalaryClaimCode",
            {nick}
          );

          if (!result || !result.ok) {
            throw new Error(result && result.error ? result.error : "Nie udało się wygenerować kodu.");
          }

          resultBox.hidden = false;
          resultBox.innerHTML = `
            Kod dla: <b>${escapeHtml(result.nick)}</b>
            <strong>${escapeHtml(result.code)}</strong>
            <span class="muted">Jednorazowy · ważny 24 godziny</span>
          `;
        } catch (err) {
          resultBox.hidden = false;
          resultBox.textContent = err.message || "Nie udało się wygenerować kodu.";
        } finally {
          button.disabled = false;
          button.innerHTML = "🔑 Generuj kod";
        }
      }
    );


  el("admin-logout")
    ?.addEventListener(
      "click",
      () => {
        const panel =
          el("admin-view");

        if (panel) {
          panel.hidden = true;
        }

        showToolView(
          "account-view"
        );
      }
    );

  const companyIncomeInput =
    el("admin-company-income");

  if (companyIncomeInput) {
    companyIncomeInput.value =
      "25000";
  }

  // v20.8 — osobne logowanie Admina nie jest już używane.
}

  // ============================================================
  // BUILDY PvP
  // ============================================================

  const BUILD_ATTR_ORDER = [
    "strength",
    "endurance",
    "agility",
    "vitality",
    "precision"
  ];

  const BUILD_ATTRS = {
    strength: {
      name:"Siła",
      icon:"✊",
      description:"Atak, przebicie pancerza, obrażenia krytyczne, krwawienie",
      perks:[
        [["Brutalny Buc","+3% przebicia pancerza"],["Ciężka Łapa","+8% ataku"]],
        [["Kat Zaułków","+2% progu egzekucji"],["Wściekły Pijak","+5% ataku gdy HP<30%"]],
        [["Łamacz Kości","+10% obrażeń krytycznych"],["Niszczyciel","+5% przebicia pancerza"]],
        [["Krwiopijca","+2% kradzieży życia"],["Nabrany Rozpęd","+2% ataku za turę"]],
        [["Szał Bitewny","+12% ataku"],["Roztrzaskiwacz","+7% przebicia pancerza"]],
        [["Herszt Bójki","+12% obrażeń krytycznych"],["Uścisk Tytana","+3% progu egzekucji"]],
        [["Dzika Furia","+8% ataku gdy HP<50%"],["Nieustępliwy Drań","+3% szansy na podwójne uderzenie"]],
        [["Bóg Mordobicia","+15% ataku"],["Totalna Zagłada","+15% obrażeń krytycznych"]],
        [["Kataklizm","+10% przebicia pancerza"],["Wcielona Furia","+10% ataku gdy HP<40%"]],
        [["Armagedon","+18% ataku, +20% obrażeń krytycznych"],["Ostateczna Zagłada","+4% progu egzekucji, +10% przebicia pancerza"]]
      ]
    },
    endurance: {
      name:"Wytrzymałość",
      icon:"🛡️",
      description:"Obrona, redukcja obrażeń, odporności",
      perks:[
        [["Skóra jak Beton","+6,8% obrony"],["Gruba Skóra","-3,75% otrzymywanych obrażeń"]],
        [["Trudny do Zbicia","+6% odporności na trafienia krytyczne"],["Łeb jak Mur","+8% odporności na ogłuszenie"]],
        [["Ostatni Bastion","-6% otrzymywanych obrażeń gdy HP<30%"],["Nie do Złamania","-4,5% otrzymywanych obrażeń"]],
        [["Żywa Barykada","+8,5% obrony"],["Jak Skała","+2 regeneracji HP"]],
        [["Tarcza Menela","+8% odporności na trafienia krytyczne"],["Nieporuszony","-6% otrzymywanych obrażeń"]],
        [["Strażnik Ulicy","+10,2% obrony"],["Kuloodporny","+10% odporności na ogłuszenie i krwawienie"]],
        [["Forteca","-7,5% otrzymywanych obrażeń gdy HP<40%"],["Mur nie do Przebicia","+10,2% obrony"]],
        [["Pancerna Skóra","-7,5% otrzymywanych obrażeń"],["Niezłomny Kozak","+10% odporności na trafienia krytyczne"]],
        [["Nieśmiertelna Skorupa","+11,9% obrony, +4 regeneracji HP"],["Wieczna Straż","-9% otrzymywanych obrażeń gdy HP<50%"]],
        [["Niezwyciężony","+8,5% obrony, -3,75% otrzymywanych obrażeń"],["Boska Tarcza","+12% wszystkich odporności"]]
      ]
    },
    agility: {
      name:"Zręczność",
      icon:"👟",
      description:"Uniki, podwójne uderzenia, kontrataki, redukcja leczenia",
      perks:[
        [["Zwinny","+2% szansy na podwójne uderzenie"],["Nieuchwytny Cień","+4% szansy na unik"]],
        [["Oportunista","+3% kontrataku, +2% szansy na krytyka"],["Gotowy na Odwet","+5% szansy na kontratak"]],
        [["Grad Ciosów","+3% szansy na podwójne uderzenie"],["Cichociemny","+4% uniku, +4% redukcji leczenia wroga"]],
        [["Refleks Kota","+4% kontrataku, +4% uniku"],["Duch Ulicy","+5% szansy na unik"]],
        [["Taniec Ostrzy","+3% podwójnego uderzenia, +2% kontrataku"],["Znak Zabójcy","+6% redukcji leczenia wroga"]],
        [["Niewidzialny","+6% szansy na unik"],["Taniec Śmierci","+3% podwójnego uderzenia, +2% szansy na krytyka"]],
        [["Miraż","+4% uniku, +5% kontrataku"],["Mistrz Riposty","+5% kontrataku, +3% podwójnego uderzenia"]],
        [["Nie do Złapania","+6% szansy na unik"],["Mistrzowskie Cięcie","+4% podwójnego uderzenia, +3% szansy na krytyka"]],
        [["Transcendencja","+6% uniku, +5% kontrataku"],["Zakrzywienie Czasu","+5% podwójnego uderzenia, +3% kontrataku"]],
        [["Boska Szybkość","+7% uniku, +6% kontrataku"],["Wszechuderzenie","+6% podwójnego uderzenia, +4% kontrataku, +3% szansy na krytyka"]]
      ]
    },
    vitality: {
      name:"Żywotność",
      icon:"📜",
      description:"HP, regeneracja, wytrzymałość",
      perks:[
        [["Żyłka Życia","+3% maksymalnego HP"],["Regenerator","+1 regeneracji HP za turę"]],
        [["Gęsta Krew","+12% odporności na krwawienie"],["Drugi Oddech","+2 regeneracji HP gdy HP<35%"]],
        [["Wiecznie Żywy","+3% maksymalnego HP"],["Wyssany Sok","+1% kradzieży życia"]],
        [["Siła Życia","+4% maksymalnego HP"],["Szybka Regeneracja","+2% maksymalnego HP/turę"]],
        [["Twarde Ciało","+4% maksymalnego HP, +5% odporności na krwawienie"],["Syfon","+2% kradzieży życia"]],
        [["Krew Tytana","+6% maksymalnego HP"],["Pijawka","+2% kradzieży życia"]],
        [["Feniks","+5 regeneracji HP gdy HP<40%"],["Pakt Krwi","+3% kradzieży życia, +3% maksymalnego HP"]],
        [["Nieśmiertelny Wigor","+14% maksymalnego HP"],["Wysysacz Dusz","+6% kradzieży życia"]],
        [["Wieczny Płomień","+18% maksymalnego HP, +3% maksymalnego HP/turę"],["Drenaż Esencji","+6% kradzieży życia, +10% maksymalnego HP"]],
        [["Nieumarły","+22% maksymalnego HP, +6 regeneracji HP gdy HP<50%"],["Bóg Życia","+7% kradzieży życia, +14% maksymalnego HP, +8% odporności na krwawienie"]]
      ]
    },
    precision: {
      name:"Precyzja",
      icon:"👓",
      description:"Celność, szansa na kryt, obrażenia krytyczne, egzekucja, ogłuszenie",
      perks:[
        [["Bystre Oko","+2% szansy na trafienie krytyczne"],["Pewna Ręka","+2% celności, +3% obrażeń krytycznych"]],
        [["Wampiryzm","+1% kradzieży życia"],["Naznaczony Śmiercią","+1% progu egzekucji"]],
        [["Śmiertelny Cios","+3% szansy na trafienie krytyczne"],["Krwotok","+5% obrażeń krytycznych"]],
        [["Snajper","+3% szansy na krytyka, +2% celności"],["Rozpruwacz","+2% ataku"]],
        [["Drapieżnik","+1% progu egzekucji, +2% szansy na krytyka"],["Słaby Punkt","+2% kradzieży życia, +6% obrażeń krytycznych"]],
        [["Znak Łowcy","+2,5% ataku"],["Skrytobójstwo","+6% szansy na trafienie krytyczne"]],
        [["Perfekcyjny Cel","+7% szansy na krytyka, +3% celności"],["Mistrz Krwawienia","+12% obrażeń krytycznych; krytyki mogą nałożyć krwawienie, redukowane odpornością"]],
        [["Oko Kata","+2% progu egzekucji, +6% szansy na krytyka"],["Szkarłatne Ostrze","+15% obrażeń krytycznych, +2,5% ataku"]],
        [["Oko Śmierci","+10% szansy na krytyka, +3% progu egzekucji"],["Wykrwawienie","+4% kradzieży życia, +18% obrażeń krytycznych"]],
        [["Jeden Strzał","+12% szansy na krytyka, +3% progu egzekucji, +25% obrażeń krytycznych"],["Bóg Krwi","+25% obrażeń krytycznych, +7% szansy na krytyka, +3% ataku"]]
      ]
    }
  };


  const BUILD_STAT_META = {
    attackFlat:["Atak bazowy",""],
    attackPct:["Atak","%"],
    defenseFlat:["Obrona bazowa",""],
    defensePct:["Obrona","%"],
    maxHpFlat:["Maks. HP — flat",""],
    maxHpPct:["Maks. HP","%"],
    accuracy:["Celność","%"],
    initiative:["Inicjatywa",""],
    firstStrike:["Pierwszy cios","%"],
    critChance:["Szansa na kryt","%"],
    critDmg:["Obrażenia krytyczne","%"],
    execute:["Próg egzekucji","%"],
    lifesteal:["Kradzież życia","%"],
    armorPen:["Przebicie pancerza","%"],
    stun:["Ogłuszenie","%"],
    bleed:["Szansa krwawienia","%"],
    bleedDamage:["Obrażenia krwawienia","%"],
    appliesBleed:["Krwawienie na kryt",""],
    evasion:["Unik","%"],
    doubleStrike:["Podwójne uderzenie","%"],
    counter:["Kontratak","%"],
    healingReduction:["Redukcja leczenia wroga","%"],
    damageReduction:["Redukcja obrażeń","%"],
    critResist:["Odporność na kryt","%"],
    stunResist:["Odporność na ogłuszenie","%"],
    bleedResist:["Odporność na krwawienie","%"],
    critBonusReduction:["Osłabienie obrażeń kryt.","%"],
    critResistBypass:["Przebicie odporności na kryt","%"],
    hpRegen:["Regeneracja HP / turę",""]
  };

  const BUILD_STAT_CAPS = {
    accuracy:140,
    critChance:65,
    critDmg:130,
    execute:18,
    lifesteal:30,
    armorPen:50,
    stun:35,
    evasion:55,
    doubleStrike:40,
    counter:40,
    healingReduction:50,
    damageReduction:60,
    critResist:50,
    stunResist:60,
    bleedResist:60,
    hpRegen:1000000
  };

  // Oficjalny frontend MenelWars pobiera `statCaps` z PvP Summary i używa
  // ich zamiast fallbacków v3.1. Tool robi to samo, jeśli użytkownik wklei
  // surowy JSON z gry. Klucze po lewej są dokładnie z PvPCombinedStats.
  const BUILD_RAW_STAT_CAP_ALIASES = {
    accuracy_percent:"accuracy",
    crit_chance_percent:"critChance",
    crit_damage_percent:"critDmg",
    execute_threshold_percent:"execute",
    lifesteal_percent:"lifesteal",
    armor_pen_percent:"armorPen",
    armor_penetration_percent:"armorPen",
    stun_chance_percent:"stun",
    evasion_percent:"evasion",
    double_strike_percent:"doubleStrike",
    counter_attack_percent:"counter",
    healing_reduction_percent:"healingReduction",
    damage_taken_reduction_percent:"damageReduction",
    crit_resist_percent:"critResist",
    stun_resist_percent:"stunResist",
    bleed_resist_percent:"bleedResist",
    hp_regen_flat:"hpRegen",
    hp_regen_effective:"hpRegen"
  };

  function buildNormalizeDynamicStatCaps(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};

    const out = {};
    const priority = {};

    Object.entries(value).forEach(([rawKey,rawValue]) => {
      const sourceKey = String(rawKey || "");
      const internalKey =
        BUILD_RAW_STAT_CAP_ALIASES[sourceKey] ||
        (Object.prototype.hasOwnProperty.call(BUILD_STAT_CAPS,sourceKey) ? sourceKey : "");
      const number = Number(rawValue);

      if (!internalKey || !Number.isFinite(number) || number < 0) return;

      // Backend walki capuje sumę regeneracji jako hp_regen_effective.
      // Jeśli odpowiedź zawiera także historyczny hp_regen_flat, efektywny
      // limit ma pierwszeństwo niezależnie od kolejności kluczy w JSON-ie.
      const itemPriority =
        sourceKey === "hp_regen_effective"
          ? 3
          : (sourceKey === "hp_regen_flat" ? 1 : 2);

      if (priority[internalKey] !== undefined && priority[internalKey] > itemPriority) {
        return;
      }

      priority[internalKey] = itemPriority;
      out[internalKey] = buildStatNumber(Math.min(1000000,number));
    });

    return out;
  }

  function buildStatCapsForSource(source) {
    const raw =
      source && source.statCaps && typeof source.statCaps === "object"
        ? source.statCaps
        : (
            source &&
            source.profile &&
            source.profile.statCaps &&
            typeof source.profile.statCaps === "object"
              ? source.profile.statCaps
              : {}
          );

    return Object.assign({},BUILD_STAT_CAPS,buildNormalizeDynamicStatCaps(raw));
  }

  function buildNewStatBag() {
    return {
      attackFlat:0,
      attackPct:0,
      defenseFlat:0,
      defensePct:0,
      maxHpFlat:0,
      maxHpPct:0,
      accuracy:0,
      initiative:0,
      firstStrike:0,
      critChance:0,
      critDmg:0,
      execute:0,
      lifesteal:0,
      armorPen:0,
      stun:0,
      bleed:0,
      bleedDamage:0,
      appliesBleed:0,
      evasion:0,
      doubleStrike:0,
      counter:0,
      healingReduction:0,
      damageReduction:0,
      critResist:0,
      stunResist:0,
      bleedResist:0,
      critBonusReduction:0,
      critResistBypass:0,
      hpRegen:0,
      hpRegenPct:0,
      levelHp:0
    };
  }

  function buildStatNumber(value) {
    const n = Number(value) || 0;
    return Math.round(n * 100) / 100;
  }

  function buildCapInfo(key,value,caps=BUILD_STAT_CAPS) {
    const raw = buildStatNumber(value);
    const cap = caps && Object.prototype.hasOwnProperty.call(caps,key)
      ? Number(caps[key])
      : undefined;
    const effective = Number.isFinite(cap)
      ? buildStatNumber(Math.min(cap,raw))
      : raw;
    const over = Number.isFinite(cap)
      ? buildStatNumber(Math.max(0,raw-cap))
      : 0;

    return {raw,effective,cap:Number.isFinite(cap) ? cap : null,over};
  }

  function buildCapStat(key,value,caps=BUILD_STAT_CAPS) {
    return buildCapInfo(key,value,caps).effective;
  }

  function buildEffectNumber(effect,pattern) {
    const match = String(effect || "").match(pattern);
    if (!match) return 0;
    return Number(String(match[1]).replace(",", ".")) || 0;
  }

  function buildApplyPerkEffect(stats,effect,extras) {
    const text = String(effect || "").trim();

    // Jeden perk może zawierać jednocześnie bonus stały i warunkowy.
    // Przykład Nieumarły:
    // "+22% maksymalnego HP, +6 regeneracji HP gdy HP<50%"
    // +22% HP liczymy zawsze, a tylko regenerację pokazujemy jako warunkową.
    const parts = text
      .split(/\s*[,;]\s*/)
      .map(part => part.trim())
      .filter(Boolean);

    const unconditionalParts = [];

    parts.forEach(part => {
      const partLower =
        part.toLocaleLowerCase("pl-PL");

      const attackPerTurn =
        part.match(
          /([+-]?\d+(?:[.,]\d+)?)%\s*ataku\s+za\s+turę/i
        );

      if (attackPerTurn) {
        extras.dynamic.push({
          type:"attackPctPerTurn",
          amount:
            Number(
              String(attackPerTurn[1])
                .replace(",",".")
            ) || 0,
          text:part
        });
        return;
      }

      if (partLower.includes("krytyki mogą nałożyć krwawienie")) {
        // W v6 odporność nadal redukuje próbę z krytyka. To nie jest już
        // bezwarunkowe, automatyczne nałożenie statusu.
        extras.special.push("Krytyki mogą nałożyć krwawienie (po odporności)");
      } else if (partLower.includes("krytyki automatycznie nakładają krwawienie")) {
        stats.appliesBleed = 1;
        extras.special.push("Krytyk automatycznie nakłada krwawienie");
      } else if (partLower.includes("gdy hp<")) {
        extras.conditional.push(part);
      } else {
        unconditionalParts.push(part);
      }
    });

    if (!unconditionalParts.length) {
      return;
    }

    const calcText =
      unconditionalParts.join(", ");

    const lower =
      calcText.toLocaleLowerCase("pl-PL");

    const add = (key,pattern,transform=value=>value) => {
      const value = buildEffectNumber(calcText,pattern);
      if (value) stats[key] += transform(value);
    };

    add("attackPct",/([+-]?\d+(?:[.,]\d+)?)%\s*ataku\b/i);
    add("armorPen",/([+-]?\d+(?:[.,]\d+)?)%\s*przebicia pancerza/i);
    add("critDmg",/([+-]?\d+(?:[.,]\d+)?)%\s*obrażeń krytycznych/i);
    add("execute",/([+-]?\d+(?:[.,]\d+)?)%\s*progu egzekucji/i);
    add("lifesteal",/([+-]?\d+(?:[.,]\d+)?)%\s*kradzieży życia/i);

    // "szansy na podwójne uderzenie" i skrócone "podwójnego uderzenia"
    let doubleBonus =
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*szansy na podwójne uderzenie/i) ||
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*podwójnego uderzenia/i);
    stats.doubleStrike += doubleBonus;

    let evasionBonus =
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*szansy na unik/i) ||
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*uniku\b/i);
    stats.evasion += evasionBonus;

    let counterBonus =
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*szansy na kontratak/i) ||
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*kontrataku/i);
    stats.counter += counterBonus;

    let critBonus =
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*szansy na trafienie krytyczne/i) ||
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*szansy na krytyka/i);
    stats.critChance += critBonus;

    add("accuracy",/([+-]?\d+(?:[.,]\d+)?)%\s*celności/i);
    add("healingReduction",/([+-]?\d+(?:[.,]\d+)?)%\s*redukcji leczenia wroga/i);
    add("defensePct",/([+-]?\d+(?:[.,]\d+)?)%\s*obrony\b/i);
    add("critResist",/([+-]?\d+(?:[.,]\d+)?)%\s*odporności na trafienia krytyczne/i);
    add("stunResist",/([+-]?\d+(?:[.,]\d+)?)%\s*odporności na ogłuszenie/i);
    add("bleedResist",/([+-]?\d+(?:[.,]\d+)?)%\s*odporności na krwawienie/i);

    // Oficjalne opisy potrafią łączyć dwie odporności jednym procentem,
    // np. „+10% odporności na ogłuszenie i krwawienie”. W takim zapisie
    // ten sam bonus dotyczy obu statystyk.
    const stunAndBleedResist =
      buildEffectNumber(
        calcText,
        /([+-]?\d+(?:[.,]\d+)?)%\s*odporności na ogłuszenie i krwawienie/i
      );
    if (stunAndBleedResist) {
      // stun został już wykryty przez krótszy wzorzec powyżej; dokładamy
      // tylko brakującą odporność na krwawienie.
      stats.bleedResist += stunAndBleedResist;
    }
    add("maxHpPct",/([+-]?\d+(?:[.,]\d+)?)%\s*maksymalnego hp/i);

    const allResist =
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*wszystkich odporności/i);
    if (allResist) {
      stats.critResist += allResist;
      stats.stunResist += allResist;
      stats.bleedResist += allResist;
    }

    // Ujemne "otrzymywane obrażenia" zamieniamy na dodatnią redukcję obrażeń.
    const taken =
      buildEffectNumber(calcText,/([+-]?\d+(?:[.,]\d+)?)%\s*otrzymywanych obrażeń/i);
    if (taken < 0) stats.damageReduction += Math.abs(taken);

    const regenPct =
      buildEffectNumber(
        calcText,
        /([+-]?\d+(?:[.,]\d+)?)%\s*regeneracji hp/i
      ) ||
      buildEffectNumber(
        calcText,
        /([+-]?\d+(?:[.,]\d+)?)%\s*maks(?:ymalnego|\.)?\s*hp\s*\/\s*turę/i
      );
    if (regenPct) {
      stats.hpRegenPct += regenPct;
    }

    const regenFlat =
      buildEffectNumber(
        calcText,
        /([+-]?\d+(?:[.,]\d+)?)(?!\s*%)\s*regeneracji hp/i
      );
    if (regenFlat) {
      stats.hpRegen += regenFlat;
    }

    // Zachowujemy nietypowe, nieprzeliczalne opisy jako efekty specjalne.
    if (
      lower.includes("krwawienie") &&
      !/odporności na (?:[^,;]*\s+i\s+)?krwawienie/i.test(calcText) &&
      !/otrzymywanych obrażeń/i.test(calcText)
    ) {
      if (!/^\+?\d+(?:[.,]\d+)?%\s*kradzieży życia/i.test(calcText)) {
        extras.special.push(calcText);
      }
    }
  }


  const BUILD_BONUS_LABELS = {
    // HP
    "hp":{key:"maxHpFlat",label:"Maks. HP",unit:"flat"},
    "max hp":{key:"maxHpFlat",label:"Maks. HP",unit:"flat"},
    "maks hp":{key:"maxHpFlat",label:"Maks. HP",unit:"flat"},
    "max hp %":{key:"maxHpPct",label:"Maks. HP (%)",unit:"pct"},
    "max hp%":{key:"maxHpPct",label:"Maks. HP (%)",unit:"pct"},
    "maks hp %":{key:"maxHpPct",label:"Maks. HP (%)",unit:"pct"},
    "maks hp%":{key:"maxHpPct",label:"Maks. HP (%)",unit:"pct"},

    // Atak / obrona — auto rozróżnia flat i procent po znaku % wartości.
    "atak":{key:"attackAuto",label:"Atak",unit:"auto"},
    "atak %":{key:"attackPct",label:"Atak (%)",unit:"pct"},
    "obrona":{key:"defenseAuto",label:"Obrona",unit:"auto"},
    "obrona %":{key:"defensePct",label:"Obrona (%)",unit:"pct"},

    // Ofensywa
    "celnosc":{key:"accuracy",label:"Celność",unit:"pct"},
    "pierwszy cios":{key:"firstStrike",label:"Pierwszy cios",unit:"pct"},
    "prog egzekucji":{key:"execute",label:"Próg egzekucji",unit:"pct"},
    "kradziez zycia":{key:"lifesteal",label:"Kradzież życia",unit:"pct"},
    "przebicie pancerza":{key:"armorPen",label:"Przebicie pancerza",unit:"pct"},
    "szansa ogluszenia":{key:"stun",label:"Szansa ogłuszenia",unit:"pct"},
    "szansa na ogluszenie":{key:"stun",label:"Szansa ogłuszenia",unit:"pct"},
    "szansa na kryt":{key:"critChance",label:"Szansa na kryt",unit:"pct"},
    "szansa na kryta":{key:"critChance",label:"Szansa na kryt",unit:"pct"},
    "obrazenia krytyczne":{key:"critDmg",label:"Obrażenia krytyczne",unit:"pct"},
    "obrazenia kryt":{key:"critDmg",label:"Obrażenia krytyczne",unit:"pct"},
    "szansa krwawienia":{key:"bleed",label:"Szansa krwawienia",unit:"pct"},
    "szansa na krwawienie":{key:"bleed",label:"Szansa krwawienia",unit:"pct"},
    "obrazenia krwawienia":{key:"bleedDamage",label:"Obrażenia krwawienia",unit:"pct"},
    "oslabienie obrazen kryt":{key:"critBonusReduction",label:"Osłabienie obrażeń kryt.",unit:"pct"},
    "oslabienie obrazen krytycznych":{key:"critBonusReduction",label:"Osłabienie obrażeń kryt.",unit:"pct"},
    "przebicie odpornosci na kryt":{key:"critResistBypass",label:"Przebicie odporności na kryt",unit:"pct"},
    "redukcja leczenia wroga":{key:"healingReduction",label:"Redukcja leczenia wroga",unit:"pct"},
    "podwojne uderzenie":{key:"doubleStrike",label:"Podwójne uderzenie",unit:"pct"},
    "kontratak":{key:"counter",label:"Kontratak",unit:"pct"},
    "unik":{key:"evasion",label:"Unik",unit:"pct"},

    // Obrona / odporności
    "redukcja obrazen":{key:"damageReduction",label:"Redukcja obrażeń",unit:"pct"},
    "odpornosc na kryta":{key:"critResist",label:"Odporność na kryt",unit:"pct"},
    "odpornosc na kryt":{key:"critResist",label:"Odporność na kryt",unit:"pct"},
    "odp na kryt":{key:"critResist",label:"Odporność na kryt",unit:"pct"},
    "odp na kryta":{key:"critResist",label:"Odporność na kryt",unit:"pct"},
    "odp na kryt szansa":{key:"critResist",label:"Odporność na kryt",unit:"pct"},
    "odp na kryta szansa":{key:"critResist",label:"Odporność na kryt",unit:"pct"},
    "odpornosc na ogluszenie":{key:"stunResist",label:"Odporność na ogłuszenie",unit:"pct"},
    "odp na ogluszenie":{key:"stunResist",label:"Odporność na ogłuszenie",unit:"pct"},
    "odpornosc na krwawienie":{key:"bleedResist",label:"Odporność na krwawienie",unit:"pct"},
    "odp na krwawienie":{key:"bleedResist",label:"Odporność na krwawienie",unit:"pct"}
  };

  function buildNormalizeBonusName(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[łŁ]/g,"l")
      .replace(/[\u0300-\u036f]/g,"")
      .replace(/\u00a0/g," ")
      .toLocaleLowerCase("pl-PL")
      // Gra potrafi zwrócić np. „Atak (%)”, „Odp. na kryt (szansa)”
      // albo ten sam tekst bez polskich znaków. Sprowadzamy to do jednego klucza.
      .replace(/[()]/g," ")
      .replace(/[.:]/g," ")
      .replace(/[^a-z0-9%]+/g," ")
      .replace(/\s+/g," ")
      .trim();
  }


  // Surowe klucze pvp_bonuses potwierdzone w source mapie gry.
  // Jeśli użytkownik wklei JSON z pvp_bonuses, ten blok jest źródłem
  // prawdy i ma pierwszeństwo przed parserem opisowych etykiet.
  const BUILD_RAW_PVP_ALIASES = {
    crit_chance_percent:["critChance",true,"Szansa na kryt"],
    crit_damage_percent:["critDmg",true,"Obrażenia krytyczne"],
    armor_pen_percent:["armorPen",true,"Przebicie pancerza"],
    armor_penetration_percent:["armorPen",true,"Przebicie pancerza"],
    hp_percent:["maxHpPct",true,"Maks. HP"],
    max_hp_percent:["maxHpPct",true,"Maks. HP"],
    hp_flat:["maxHpFlat",false,"Maks. HP"],
    max_hp_flat:["maxHpFlat",false,"Maks. HP"],
    double_strike_percent:["doubleStrike",true,"Podwójne uderzenie"],
    first_strike_percent:["firstStrike",true,"Pierwszy cios"],
    execute_threshold_percent:["execute",true,"Próg egzekucji"],
    stun_chance_percent:["stun",true,"Szansa ogłuszenia"],
    bleed_chance_percent:["bleed",true,"Szansa krwawienia"],
    bleed_damage_percent:["bleedDamage",true,"Obrażenia krwawienia"],
    applies_bleed:["appliesBleed",false,"Krwawienie na kryt"],
    evasion_percent:["evasion",true,"Unik"],
    accuracy_percent:["accuracy",true,"Celność"],
    crit_resist_percent:["critResist",true,"Odporność na kryt"],
    counter_attack_percent:["counter",true,"Kontratak"],
    damage_taken_reduction_percent:["damageReduction",true,"Redukcja obrażeń"],
    stun_resist_percent:["stunResist",true,"Odporność na ogłuszenie"],
    bleed_resist_percent:["bleedResist",true,"Odporność na krwawienie"],
    lifesteal_percent:["lifesteal",true,"Kradzież życia"],
    hp_regen_flat:["hpRegen",false,"Regeneracja HP / turę"],
    hp_regen_percent:["hpRegenPct",true,"Regeneracja HP"],
    healing_reduction_percent:["healingReduction",true,"Redukcja leczenia wroga"],
    attack_percent:["attackPct",true,"Atak"],
    defense_percent:["defensePct",true,"Obrona"],
    attack_flat:["attackFlat",false,"Atak"],
    defense_flat:["defenseFlat",false,"Obrona"],
    initiative:["initiative",false,"Inicjatywa"]
  };

  function buildFindRawPvpObject(value) {
    if (!value || typeof value !== "object") return null;
    if (value.pvp_bonuses && typeof value.pvp_bonuses === "object") return value.pvp_bonuses;
    const keys = Object.keys(value);
    if (keys.some(k=>BUILD_RAW_PVP_ALIASES[k])) return value;

    const nonBonusContainers = new Set([
      "statCaps","stat_caps",
      "combinedStats","combined_stats",
      "baseStats","base_stats",
      "skillBonuses","skill_bonuses",
      "setPvpBonuses","set_pvp_bonuses",
      "miscPvpBonuses","misc_pvp_bonuses",
      "gangUpgradeBonuses","gang_upgrade_bonuses"
    ]);

    for (const [childKey,child] of Object.entries(value)) {
      if (nonBonusContainers.has(childKey)) continue;
      if (child && typeof child === "object") {
        const found = buildFindRawPvpObject(child);
        if (found) return found;
      }
    }
    return null;
  }

  function buildFindRawStatCapsObject(value) {
    if (!value || typeof value !== "object") return null;

    // Nie próbujemy zgadywać po samych nazwach statystyk: pvp_bonuses i
    // statCaps używają częściowo tych samych kluczy. Dynamiczne limity
    // uznajemy za wiarygodne wyłącznie, gdy JSON nazywa je wprost.
    if (value.statCaps && typeof value.statCaps === "object") {
      return value.statCaps;
    }

    if (value.stat_caps && typeof value.stat_caps === "object") {
      return value.stat_caps;
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") {
        const found = buildFindRawStatCapsObject(child);
        if (found) return found;
      }
    }

    return null;
  }

  function buildFindExplicitPvpBonusesObject(value) {
    if (!value || typeof value !== "object") return null;

    if (value.pvp_bonuses && typeof value.pvp_bonuses === "object") {
      return value.pvp_bonuses;
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") {
        const found = buildFindExplicitPvpBonusesObject(child);
        if (found) return found;
      }
    }

    return null;
  }

  function buildCollectPvpSummaryBonusGroups(value,groups=[],seen=new Set()) {
    if (!value || typeof value !== "object" || seen.has(value)) return groups;
    seen.add(value);

    const add = (keys,source,kind="equipment") => {
      for (const key of keys) {
        const candidate = value[key];
        if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
          groups.push({source,kind,bonuses:candidate});
          break;
        }
      }
    };

    add(["setPvpBonuses","set_pvp_bonuses"],"Set (raw)");
    add(["miscPvpBonuses","misc_pvp_bonuses"],"Akcesoria / misc (raw)");
    add(["gangUpgradeBonuses","gang_upgrade_bonuses"],"Gang (raw)","gang");

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") {
        buildCollectPvpSummaryBonusGroups(child,groups,seen);
      }
    }

    return groups;
  }

  function buildPushRawEquipmentEntries(bonuses,source,entries,unknown) {
    Object.entries(bonuses || {}).forEach(([rawKey,rawValue])=>{
      const def = BUILD_RAW_PVP_ALIASES[String(rawKey)];
      const number = Number(rawValue);
      if (!def) {
        if (Number.isFinite(number) && number !== 0) unknown.push(`${source}: ${rawKey}`);
        return;
      }
      if (!Number.isFinite(number) || number === 0) return;
      entries.push({
        source,
        name:def[2],
        key:def[0],
        value:buildStatNumber(number),
        percent:Boolean(def[1]),
        rawKey:String(rawKey)
      });
    });
  }

  function buildPushRawGangEntries(bonuses,source,entries,unknown) {
    const aliases = {
      cellarAttack:["attackFlat",false,"Atak","Gang — Piwnica"],
      cellar_attack:["attackFlat",false,"Atak","Gang — Piwnica"],
      sewerDefense:["defenseFlat",false,"Obrona","Gang — Bagno"],
      sewer_defense:["defenseFlat",false,"Obrona","Gang — Bagno"],
      gymHp:["maxHpFlat",false,"Maks. HP","Gang — Siłownia"],
      gym_hp:["maxHpFlat",false,"Maks. HP","Gang — Siłownia"],
      shootingRangeAccuracy:["accuracy",true,"Celność","Gang — Strzelnica"],
      shooting_range_accuracy:["accuracy",true,"Celność","Gang — Strzelnica"]
    };

    Object.entries(bonuses || {}).forEach(([rawKey,rawValue])=>{
      const def = aliases[String(rawKey)];
      const number = Number(rawValue);
      if (!def) {
        if (Number.isFinite(number) && number !== 0) unknown.push(`${source}: ${rawKey}`);
        return;
      }
      if (!Number.isFinite(number) || number === 0) return;
      entries.push({
        source:def[3],
        name:def[2],
        key:def[0],
        value:buildStatNumber(number),
        percent:Boolean(def[1]),
        rawKey:String(rawKey)
      });
    });
  }

  function buildParseRawPvpBonuses(text) {
    const raw = String(text || "").trim();
    if (!raw || !raw.includes("{")) return null;
    const candidates = [raw];
    const pvpMatch = raw.match(/["']?pvp_bonuses["']?\s*:\s*(\{[^{}]*\})/s);
    // Najpierw próbujemy cały JSON PvP Summary, bo tylko tam mogą być
    // równolegle setPvpBonuses, miscPvpBonuses, gangUpgradeBonuses i statCaps.
    // Wycięty pvp_bonuses jest fallbackiem dla niepełnych wklejek.
    if (pvpMatch) candidates.push(pvpMatch[1]);

    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate.replace(/'([^']*)'\s*:/g,'"$1":'));
        const rawStatCaps = buildFindRawStatCapsObject(parsed);
        const statCaps = buildNormalizeDynamicStatCaps(rawStatCaps || {});
        const entries = [];
        const unknown = [];

        // Jeśli w danych występuje jawne pvp_bonuses, traktujemy je jako
        // autorytatywny, już zagregowany zestaw i nie dokładamy równolegle
        // set/misc/gang, aby nie policzyć tych samych bonusów podwójnie.
        const explicit = buildFindExplicitPvpBonusesObject(parsed);
        if (explicit) {
          buildPushRawEquipmentEntries(
            explicit,
            "pvp_bonuses (raw)",
            entries,
            unknown
          );
        } else {
          const groups = buildCollectPvpSummaryBonusGroups(parsed);

          if (groups.length) {
            groups.forEach(group=>{
              if (group.kind === "gang") {
                buildPushRawGangEntries(group.bonuses,group.source,entries,unknown);
              } else {
                buildPushRawEquipmentEntries(group.bonuses,group.source,entries,unknown);
              }
            });
          } else {
            // Fallback dla wklejonego pojedynczego obiektu bonusów bez nazwy.
            const bonuses = buildFindRawPvpObject(parsed);
            if (bonuses) {
              buildPushRawEquipmentEntries(
                bonuses,
                "pvp_bonuses (raw)",
                entries,
                unknown
              );
            }
          }
        }

        if (!entries.length && !Object.keys(statCaps).length && !unknown.length) continue;

        return {
          entries,
          unknown:[...new Set(unknown)],
          rawAuthoritative:true,
          statCaps
        };
      } catch (err) {}
    }
    return null;
  }

  function buildParseBonusText(text) {
    const rawParsed = buildParseRawPvpBonuses(text);
    if (
      rawParsed &&
      (
        rawParsed.entries.length ||
        Object.keys(rawParsed.statCaps || {}).length
      )
    ) {
      return rawParsed;
    }

    const entries = [];
    const unknown = [];

    const rawLines = String(text || "")
      .replace(/\r/g,"")
      .split("\n");

    const lines = rawLines
      .map(line => String(line || "")
        // Markdown link: [Atak](url) -> Atak
        .replace(/\[([^\]]+)\]\([^)]+\)/g,"$1")
        // Markdown image / standalone image label is not a stat.
        .replace(/!\[[^\]]*\]\([^)]+\)/g,"")
        .replace(/\*\*/g,"")
        .replace(/\*/g,"")
        .replace(/\u00a0/g," ")
        .trim()
      )
      .filter(Boolean)
      .filter(line => !/powyższe atrybuty/i.test(line));

    let currentSetName = "";

    const resolveDefinition = statName => {
      const normalized =
        buildNormalizeBonusName(statName);

      return {
        normalized,
        def:BUILD_BONUS_LABELS[normalized] || null
      };
    };

    const pushEntry = (
      sourceName,
      statName,
      value,
      isPercent
    ) => {
      const number = Number(
        String(value).replace(",",".")
      );

      const resolved =
        resolveDefinition(statName);

      if (
        !resolved.def ||
        !Number.isFinite(number)
      ) {
        return false;
      }

      const def = resolved.def;
      let key = def.key;

      if (key === "attackAuto") {
        key = isPercent
          ? "attackPct"
          : "attackFlat";
      }

      if (key === "defenseAuto") {
        key = isPercent
          ? "defensePct"
          : "defenseFlat";
      }

      if (
        def.key === "maxHpFlat" &&
        isPercent
      ) {
        key = "maxHpPct";
      }

      entries.push({
        source:String(sourceName || "Set").trim(),
        name:String(statName || def.label).trim(),
        key,
        value:buildStatNumber(number),
        percent:Boolean(isPercent)
      });

      return true;
    };

    const addPrefixedEntry = (
      labelLine,
      valueLine
    ) => {
      const match =
        String(labelLine || "")
          .match(
            /^(Set|Akcesoria|Gang\s*[—–-]\s*.+?)\s+(.+?)\s*$/i
          );

      const valueMatch =
        String(valueLine || "")
          .match(
            /^\s*[⚔️]?\s*\+\s*([0-9]+(?:[.,][0-9]+)?)(%)?\s*$/
          );

      if (!match || !valueMatch) {
        return false;
      }

      return pushEntry(
        match[1].replace(/\s+/g," ").trim(),
        match[2].replace(/\s+/g," ").trim(),
        valueMatch[1],
        Boolean(valueMatch[2])
      );
    };

    const addStandaloneLine = (
      line,
      sourceName
    ) => {
      let clean =
        String(line || "")
          .replace(/^[⚔️\s]+/u,"")
          .trim();

      if (!clean) {
        return false;
      }

      // Format setów, np.:
      // +8% Unik
      // +500 Max HP
      // +10% Obrazenia krytyczne
      let match =
        clean.match(
          /^\+\s*([0-9]+(?:[.,][0-9]+)?)(%)?\s*(.+?)\s*$/i
        );

      if (match) {
        return pushEntry(
          sourceName,
          match[3],
          match[1],
          Boolean(match[2])
        );
      }

      // Format stron setów, np.:
      // Atak +20 atak
      // Obrona +15 obrona
      // HP +5 max HP
      match =
        clean.match(
          /^(.+?)\s*\+\s*([0-9]+(?:[.,][0-9]+)?)(%)?\s*(.*?)\s*$/i
        );

      if (match) {
        const before = match[1].trim();
        const after = match[4].trim();

        // Preferujemy nazwę po wartości, jeśli jest prawidłową statystyką
        // ("HP +5 max HP"), w przeciwnym razie nazwę przed wartością.
        const afterDef =
          after
            ? resolveDefinition(after).def
            : null;

        const beforeDef =
          resolveDefinition(before).def;

        const statName =
          afterDef
            ? after
            : (
                beforeDef
                  ? before
                  : ""
              );

        if (statName) {
          return pushEntry(
            sourceName,
            statName,
            match[2],
            Boolean(match[3])
          );
        }
      }

      return false;
    };

    for (
      let i=0;
      i<lines.length;
      i++
    ) {
      const line = lines[i];

      const setHeading =
        line.match(
          /(?:czesc|część)\s+zestawu\s*:\s*(.+)$/i
        );

      if (setHeading) {
        currentSetName =
          setHeading[1]
            .replace(/\s+/g," ")
            .trim();
        continue;
      }

      if (
        /^wymagane przedmioty\s*:/i.test(line) ||
        /^bonusy za komplet\s*:/i.test(line) ||
        /^bonus za ulepszenie/i.test(line) ||
        /^(set|akcesoria|gang)\s*:?$/i.test(line) ||
        /^t\d+\s*/i.test(line) ||
        /^image$/i.test(line)
      ) {
        continue;
      }

      // Dotychczasowy format PWA:
      // Akcesoria Atak
      // +11.10%
      if (
        i+1 < lines.length &&
        addPrefixedEntry(
          line,
          lines[i+1]
        )
      ) {
        i++;
        continue;
      }

      // Dotychczasowy format jednowierszowy:
      // Akcesoria Atak +11.10%
      const prefixedOneLine =
        line.match(
          /^(Set|Akcesoria|Gang\s*[—–-]\s*.+?)\s+(.+?)\s*\+\s*([0-9]+(?:[.,][0-9]+)?)(%)?\s*$/i
        );

      if (
        prefixedOneLine &&
        pushEntry(
          prefixedOneLine[1],
          prefixedOneLine[2],
          prefixedOneLine[3],
          Boolean(prefixedOneLine[4])
        )
      ) {
        continue;
      }

      const sourceName =
        currentSetName
          ? `Set · ${currentSetName}`
          : "Set";

      if (
        addStandaloneLine(
          line,
          sourceName
        )
      ) {
        continue;
      }

      // Samotna wartość po nierozpoznanej etykiecie nie jest osobnym błędem.
      if (
        /^\s*[⚔️]?\s*\+\s*[0-9]+(?:[.,][0-9]+)?%?\s*$/u.test(line)
      ) {
        continue;
      }

      // Nazwy elementów zestawu / treści sklepu nie są błędami importera.
      if (
        /^https?:\/\//i.test(line) ||
        /złota moneta/i.test(line) ||
        /\b(kup|brakuje)\b/i.test(line)
      ) {
        continue;
      }

      unknown.push(line);
    }

    return {
      entries,
      unknown,
      statCaps:{}
    };
  }

  function buildApplyImportedBonuses(stats,source,options={}) {
    const entries = Array.isArray(source && source.bonuses) ? source.bonuses : [];
    const skipProfileFlat = options.skipProfileFlat !== false;
    const profile = buildProfileStats(source || {});
    const usesCombatStart = Boolean(
      profile.provided &&
      profile.provided.combatAttack &&
      profile.provided.combatDefense &&
      profile.provided.combatHp
    );

    entries.forEach(entry => {
      const key = String(entry && entry.key || "");
      const value = Number(entry && entry.value);

      if (!Object.prototype.hasOwnProperty.call(stats,key) || !Number.isFinite(value)) {
        return;
      }

      // Trzy liczby z ekranu „Statystyki startowe w walce” zawierają już
      // wszystkie płaskie i procentowe bonusy ATK / DEF / HP (set, akcesoria,
      // gang itd.). Pozostawiamy wpis w podglądzie importu, ale nigdy nie
      // dokładamy go drugi raz do mechaniki walki.
      if (
        usesCombatStart &&
        ["attackFlat","attackPct","defenseFlat","defensePct","maxHpFlat","maxHpPct"].includes(key)
      ) {
        return;
      }

      // Zgodność ze starymi, zapisanymi buildami, które korzystają jeszcze
      // z pola profilu Postaci zamiast trzech statystyk startowych z walki.
      if (
        skipProfileFlat &&
        (key === "attackFlat" || key === "defenseFlat")
      ) {
        return;
      }

      stats[key] += value;
    });
  }

  function buildRenderBonusPreview() {
    const host = el("build-bonus-preview");
    if (!host) return;

    const entries = Array.isArray(buildState.bonuses) ? buildState.bonuses : [];
    const statCaps = buildNormalizeDynamicStatCaps(buildState.statCaps || {});
    const capEntries = Object.entries(statCaps);

    if (!entries.length && !capEntries.length) {
      host.innerHTML = `<div class="muted">Brak wczytanych bonusów dodatkowych i dynamicznych limitów PvP.</div>`;
      return;
    }

    const bonusesHtml = entries.map(entry => `
      <div class="build-bonus-row">
        <span><b>${escapeHtml(entry.source)}</b> · ${escapeHtml(entry.name)}</span>
        <strong>${entry.key === "appliesBleed" ? (Number(entry.value) > 0 ? "tak" : "nie") : `+${escapeHtml(buildFormatPlainNumber(entry.value))}${entry.percent ? "%" : ""}`}</strong>
      </div>
    `).join("");

    const capsHtml = capEntries.length
      ? `
        <div class="build-bonus-cap-note">
          <b>🎯 Dynamiczne limity z PvP Summary:</b>
          ${
            capEntries
              .map(([key,value]) => {
                const meta = BUILD_STAT_META[key] || [key,""];
                return `${escapeHtml(meta[0])} ${escapeHtml(buildFormatPlainNumber(value))}${escapeHtml(meta[1] || "")}`;
              })
              .join(" · ")
          }
        </div>
      `
      : "";

    host.innerHTML = bonusesHtml + capsHtml;
  }

  function buildFormatPlainNumber(value) {
    const n = buildStatNumber(value);
    return n.toLocaleString("pl-PL",{
      minimumFractionDigits:Number.isInteger(n) ? 0 : 1,
      maximumFractionDigits:2
    });
  }

  function buildImportBonuses() {
    const text = el("build-bonus-text")?.value || "";
    const status = el("build-bonus-status");
    const parsed = buildParseBonusText(text);

    buildState.bonuses = parsed.entries;
    buildState.statCaps = buildNormalizeDynamicStatCaps(parsed.statCaps || {});
    buildState.bonusText = text;
    if (!buildState.profile || typeof buildState.profile !== "object") buildState.profile = buildEmptyState().profile;
    const capCount = Object.keys(buildState.statCaps).length;
    buildState.profile.bonusesConfirmed = Boolean(parsed.entries.length || capCount);

    if (!parsed.entries.length && !capCount) {
      status.textContent = parsed.unknown.length
        ? "❌ Nie rozpoznałem żadnego bonusu z wklejonego tekstu."
        : "Wklej bonusy z gry.";
    } else {
      const parts = [];
      if (parsed.entries.length) parts.push(`${parsed.entries.length} bonusów`);
      if (capCount) parts.push(`${capCount} dynamicznych limitów PvP`);
      status.textContent =
        `✅ Wczytano ${parts.join(" i ")}.` +
        (parsed.unknown.length ? ` ⚠️ Pominięto ${parsed.unknown.length} nierozpoznanych wierszy.` : "");
    }

    buildRenderBonusPreview();
    renderBuildStats();
  }

  function buildClearBonuses() {
    buildState.bonuses = [];
    buildState.statCaps = {};
    buildState.bonusText = "";
    if (!buildState.profile || typeof buildState.profile !== "object") buildState.profile = buildEmptyState().profile;
    buildState.profile.bonusesConfirmed = false;
    if (el("build-bonus-text")) el("build-bonus-text").value = "";
    if (el("build-bonus-status")) el("build-bonus-status").textContent = "Bonusy dodatkowe zostały wyczyszczone.";
    buildRenderBonusPreview();
    renderBuildStats();
  }


  function buildProfileStats(source) {
    const profile =
      source &&
      source.profile &&
      typeof source.profile === "object"
        ? source.profile
        : {};

    const cleanPositive = (value,fallback) => {
      const number = Number(value);
      return Number.isFinite(number) && number >= 1
        ? buildStatNumber(number)
        : fallback;
    };

    const cleanNonNegative = (value,fallback=0) => {
      const number = Number(value);
      return Number.isFinite(number) && number >= 0
        ? buildStatNumber(number)
        : fallback;
    };

    const cleanCharacterLevel = (value,fallback=1) => {
      const number = Number(value);
      return Number.isInteger(number) && number >= 1
        ? Math.min(100000,number)
        : fallback;
    };

    const supplied =
      profile.provided && typeof profile.provided === "object"
        ? profile.provided
        : null;
    const has = keyName =>
      supplied
        ? Boolean(supplied[keyName])
        : Object.prototype.hasOwnProperty.call(profile,keyName);

    const validPositive = keyName =>
      Number.isFinite(Number(profile[keyName])) && Number(profile[keyName]) >= 1;
    const validNonNegative = keyName =>
      Number.isFinite(Number(profile[keyName])) && Number(profile[keyName]) >= 0;

    return {
      characterLevel:cleanCharacterLevel(profile.characterLevel,1),
      attack:cleanPositive(profile.attack,1),
      defense:cleanPositive(profile.defense,1),
      baseHp:cleanPositive(profile.baseHp,100),
      petHp:cleanNonNegative(profile.petHp,0),
      eqHp:cleanNonNegative(profile.eqHp,0),
      combatAttack:cleanPositive(profile.combatAttack,0),
      combatDefense:cleanPositive(profile.combatDefense,0),
      combatHp:cleanPositive(profile.combatHp,0),
      breakthroughs:buildNormalizeBreakthroughs(profile.breakthroughs),
      provided:{
        attack:has("attack") && validPositive("attack"),
        defense:has("defense") && validPositive("defense"),
        baseHp:has("baseHp") && validPositive("baseHp"),
        petHp:has("petHp") && validNonNegative("petHp"),
        eqHp:has("eqHp") && validNonNegative("eqHp"),
        combatAttack:has("combatAttack") && validPositive("combatAttack"),
        combatDefense:has("combatDefense") && validPositive("combatDefense"),
        combatHp:has("combatHp") && validPositive("combatHp")
      },
      bonusesConfirmed:Boolean(profile.bonusesConfirmed)
    };
  }

  function buildCalculateStats(source) {
    const attributes = source && source.attributes ? source.attributes : {};
    const perks = source && source.perks ? source.perks : {};

    const STR = Number(attributes.strength) || 0;
    const END = Number(attributes.endurance) || 0;
    const AGI = Number(attributes.agility) || 0;
    const VIT = Number(attributes.vitality) || 0;
    const PRC = Number(attributes.precision) || 0;
    const profile = buildProfileStats(source);

    const usedAttributePoints =
      STR + END + AGI + VIT + PRC;

    const requiredLevel =
      Math.max(
        1,
        Math.ceil(usedAttributePoints / 2)
      );

    // Poziom wynika bezpośrednio z liczby rozdanych punktów. Dokładne
    // ATK/DEF/HP pobieramy z ekranu startowego walki, bez rozbijania HP.
    const characterLevel = requiredLevel;

    const stats = buildNewStatBag();
    const extras = {
      conditional:[],
      dynamic:[],
      special:[]
    };

    // Mechaniki atrybutów dokładnie według ekranów z gry.
    stats.attackFlat = profile.attack + STR * 0.5 + AGI * 0.5 + PRC * 0.4;
    stats.attackPct = STR * 0.45;

    stats.defenseFlat = profile.defense + END * 1.4025;
    stats.defensePct = END * 0.5525;

    stats.levelHp =
      characterLevel * 5;

    stats.maxHpFlat =
      profile.baseHp +
      stats.levelHp +
      profile.petHp +
      profile.eqHp +
      VIT * 1.5;
    stats.maxHpPct = VIT * 0.95;

    stats.accuracy = 85 + PRC * 0.5;
    stats.initiative = 3 + PRC * 0.3;
    stats.firstStrike = PRC * 0.25;

    stats.critChance = 3 + PRC * 0.5 + AGI * 0.3;
    stats.critDmg = 10 + STR * 0.6 + PRC * 0.5;

    stats.execute = 2 + PRC * 0.15;
    stats.lifesteal = PRC * 0.15;
    stats.armorPen = STR * 0.3 + PRC * 0.15;

    stats.stun = PRC * 0.4;
    stats.bleed = STR * 0.3 + AGI * 0.3 + PRC * 0.2;

    stats.evasion = 2 + AGI * 0.35;
    stats.doubleStrike = AGI * 0.5;
    stats.counter = AGI * 0.3;
    stats.healingReduction = AGI * 0.8;

    stats.damageReduction = END * 0.135 + VIT * 0.15;
    stats.critResist = END * 0.4;
    stats.stunResist = END * 0.4;
    stats.bleedResist = VIT * 0.5;
    stats.critBonusReduction = VIT * 0.2;
    stats.critResistBypass = PRC * 0.2;

    stats.hpRegen = VIT * 0.15;

    BUILD_ATTR_ORDER.forEach(attrKey => {
      const selected = perks[attrKey] || {};
      const attr = BUILD_ATTRS[attrKey];

      Object.keys(selected).forEach(tierKey => {
        const tier = Number(tierKey);
        const choice = selected[tierKey];
        if (!tier || tier < 1 || tier > 10 || (choice !== "A" && choice !== "B")) return;

        const pair = attr.perks[tier - 1];
        if (!pair) return;

        const perk = pair[choice === "A" ? 0 : 1];
        if (!perk) return;

        buildApplyPerkEffect(stats,perk[1],extras);
      });
    });

    buildApplyImportedBonuses(stats,source);

    if (Number(stats.appliesBleed) > 0) {
      extras.special.push("Krytyk automatycznie nakłada krwawienie");
    }

    // Perki typu "+3% regeneracji HP" regenerują procent AKTUALNEGO
    // maksymalnego HP na turę. Najpierw wyliczamy końcowe HP po bonusie %,
    // a dopiero potem zamieniamy procent regeneracji na wartość / turę.
    const maxHpForRegen =
      profile.provided && profile.provided.combatHp
        ? profile.combatHp
        : buildStatNumber(
            (Number(stats.maxHpFlat) || 0) *
            (1 + (Number(stats.maxHpPct) || 0) / 100)
          );

    if (stats.hpRegenPct) {
      stats.hpRegen +=
        maxHpForRegen *
        stats.hpRegenPct /
        100;
    }

    const rawStats = {};
    const capInfo = {};
    const effectiveStatCaps = buildStatCapsForSource(source || {});
    // Silnik v6 rozszerza limity dopiero na końcu odpowiednich drzewek.
    // Między 40 a 50 pkt wzrost jest liniowy.
    const suppliedCaps = buildNormalizeDynamicStatCaps(
      source && source.statCaps && typeof source.statCaps === "object"
        ? source.statCaps
        : (source?.profile?.statCaps || {})
    );
    if (!Object.prototype.hasOwnProperty.call(suppliedCaps,"critChance")) effectiveStatCaps.critChance = 65 + Math.max(0,Math.min(10,PRC - 40)) * 1.5;
    if (!Object.prototype.hasOwnProperty.call(suppliedCaps,"doubleStrike")) effectiveStatCaps.doubleStrike = 40 + Math.max(0,Math.min(10,AGI - 40)) * 1.5;
    if (!Object.prototype.hasOwnProperty.call(suppliedCaps,"evasion")) effectiveStatCaps.evasion = 55 + Math.max(0,Math.min(10,AGI - 40)) * 0.5;
    if (!Object.prototype.hasOwnProperty.call(suppliedCaps,"hpRegen")) {
      effectiveStatCaps.hpRegen = buildStatNumber(
        maxHpForRegen * Math.min(3,VIT * 0.06) / 100
      );
    }

    Object.keys(stats).forEach(key => {
      const info = buildCapInfo(key,stats[key],effectiveStatCaps);
      rawStats[key] = info.raw;
      capInfo[key] = info;
      stats[key] = info.effective;
    });

    // Usuń duplikaty opisów warunkowych/dynamicznych/specjalnych.
    extras.conditional = [...new Set(extras.conditional)];

    const dynamicSeen =
      new Set();

    extras.dynamic =
      extras.dynamic.filter(item => {
        const key =
          `${item.type}|${item.amount}|${item.text}`;

        if (dynamicSeen.has(key)) {
          return false;
        }

        dynamicSeen.add(key);
        return true;
      });

    extras.special = [...new Set(extras.special)];

    return {
      stats,
      rawStats,
      capInfo,
      extras,
      requiredLevel,
      characterLevel,
      characterLevelProvided:true,
      combatStart:{
        attack:profile.combatAttack,
        defense:profile.combatDefense,
        hp:profile.combatHp,
        provided:Boolean(profile.provided && profile.provided.combatAttack && profile.provided.combatDefense && profile.provided.combatHp)
      }
    };
  }

  function buildFormatStatValue(key,value) {
    const meta = BUILD_STAT_META[key] || [key,""];
    const suffix = meta[1] || "";
    const n = buildStatNumber(value);

    return `${n.toLocaleString("pl-PL",{
      minimumFractionDigits:Number.isInteger(n) ? 0 : 1,
      maximumFractionDigits:2
    })}${suffix}`;
  }

  function buildBaseStatBag(source) {
    const stats = buildNewStatBag();
    const profile = buildProfileStats(source);

    // Wartości startowe / wpisane z profilu postaci.
    stats.attackFlat = profile.attack;
    stats.defenseFlat = profile.defense;
    stats.maxHpFlat = profile.baseHp;

    // Bazowe wartości mechanik PvP przy 0 pkt atrybutów.
    stats.accuracy = 85;
    stats.initiative = 3;
    stats.critChance = 3;
    stats.critDmg = 10;
    stats.execute = 2;
    stats.evasion = 2;

    return stats;
  }

  function buildFinalPrimaryStats(calculated) {
    const combatStart=calculated && calculated.combatStart;
    if (combatStart && combatStart.provided) {
      return {
        attack:buildStatNumber(combatStart.attack),
        defense:buildStatNumber(combatStart.defense),
        hp:buildStatNumber(combatStart.hp)
      };
    }
    const stats =
      calculated && calculated.stats
        ? calculated.stats
        : buildNewStatBag();

    const attack =
      buildStatNumber(
        (Number(stats.attackFlat) || 0) *
        (1 + (Number(stats.attackPct) || 0) / 100)
      );

    const defense =
      buildStatNumber(
        (Number(stats.defenseFlat) || 0) *
        (1 + (Number(stats.defensePct) || 0) / 100)
      );

    const hp =
      buildStatNumber(
        (Number(stats.maxHpFlat) || 0) *
        (1 + (Number(stats.maxHpPct) || 0) / 100)
      );

    return {
      attack,
      defense,
      hp
    };
  }

  function buildStatsHtml(source) {
    const calculated = buildCalculateStats(source);
    const extras = calculated.extras;
    const usesCombatStart=Boolean(calculated.combatStart && calculated.combatStart.provided);
    const finalPrimary =
      buildFinalPrimaryStats(calculated);

    // Rozdzielamy wartości bazowe gry, wkład buildu i bonusy z itemów.
    // Razem nadal pokazuje faktyczną wartość po zastosowaniu limitu gry.
    const buildOnlySource = Object.assign(
      {},
      source || {},
      {
        bonuses:[],
        profile:Object.assign(
          {},
          buildProfileStats(source || {}),
          {
            petHp:0,
            eqHp:0
          }
        )
      }
    );
    const buildOnly = buildCalculateStats(buildOnlySource);

    const baseStats = buildBaseStatBag(source);
    const buildContribution = buildNewStatBag();

    Object.keys(buildContribution).forEach(key => {
      buildContribution[key] =
        buildStatNumber(
          (Number(buildOnly.rawStats[key]) || 0) -
          (Number(baseStats[key]) || 0)
        );
    });

    const itemStats = buildNewStatBag();
    buildApplyImportedBonuses(
      itemStats,
      source || {},
      {skipProfileFlat:true}
    );

    const profileForItems = buildProfileStats(source || {});
    itemStats.maxHpFlat +=
      profileForItems.petHp +
      profileForItems.eqHp;

    const groups = [
      {
        title:"⚔️ Atak",
        finalKind:"attack",
        finalLabel:"Atak po przeliczeniu",
        keys:[
          "attackFlat","attackPct","accuracy","initiative","firstStrike",
          "critChance","critDmg","execute","lifesteal","armorPen","stun","bleed","bleedDamage","critResistBypass"
        ]
      },
      {
        title:"👟 Mobilność i kontrola",
        keys:["evasion","doubleStrike","counter","healingReduction"]
      },
      {
        title:"🛡️ Obrona",
        finalKind:"defense",
        finalLabel:"Obrona po przeliczeniu",
        keys:[
          "defenseFlat","defensePct","damageReduction",
          "critResist","stunResist","bleedResist","critBonusReduction"
        ]
      },
      {
        title:"❤️ Życie",
        finalKind:"hp",
        finalLabel:"HP po przeliczeniu",
        levelHpRow:true,
        keys:["maxHpFlat","maxHpPct","hpRegen"]
      }
    ];

    const sourceValue = (key,value,emptyAsDash=false) => {
      const n = buildStatNumber(value);
      if (emptyAsDash && n === 0) return "—";
      return buildFormatStatValue(key,n);
    };

    const totalValueHtml = key => {
      const info = calculated.capInfo[key];
      const value = calculated.stats[key];

      if (!info || info.cap === null) {
        return `<strong>${escapeHtml(buildFormatStatValue(key,value))}</strong>`;
      }

      if (info.over > 0) {
        return `
          <strong class="build-stat-capped">
            ${escapeHtml(buildFormatStatValue(key,value))}
            <small>MAX (+${escapeHtml(buildFormatPlainNumber(info.over))}${BUILD_STAT_META[key][1] || ""} ponad)</small>
          </strong>
        `;
      }

      if (info.effective === info.cap) {
        return `
          <strong class="build-stat-capped">
            ${escapeHtml(buildFormatStatValue(key,value))}
            <small>MAX</small>
          </strong>
        `;
      }

      return `
        <strong>
          ${escapeHtml(buildFormatStatValue(key,value))}
          <small>/ ${escapeHtml(buildFormatPlainNumber(info.cap))}${BUILD_STAT_META[key][1] || ""} max</small>
        </strong>
      `;
    };

    const finalPrimaryValue = value => {
      const n = buildStatNumber(value);

      return n.toLocaleString(
        "pl-PL",
        {
          minimumFractionDigits:Number.isInteger(n) ? 0 : 1,
          maximumFractionDigits:2
        }
      );
    };

    const groupsHtml = groups.map(group => {
      const finalRow =
        // ATK / DEF / HP wpisane z ekranu gry są już wartościami startowymi
        // w walce. Nie pokazujemy ich drugi raz jako „po przeliczeniu”, bo
        // sugerowałoby to dodatkowe (i niepotrzebne) wyliczenie przez Tool.
        group.finalKind && !usesCombatStart
          ? (() => {
              const value =
                finalPrimary[group.finalKind];

              let formula = "";

              if (usesCombatStart) {
                formula="wartość z ekranu „Statystyki startowe w walce”";
              } else if (group.finalKind === "attack") {
                formula =
                  `${finalPrimaryValue(calculated.stats.attackFlat)} × ` +
                  `(1 + ${finalPrimaryValue(calculated.stats.attackPct)}%)`;
              }

              if (group.finalKind === "defense") {
                formula =
                  `${finalPrimaryValue(calculated.stats.defenseFlat)} × ` +
                  `(1 + ${finalPrimaryValue(calculated.stats.defensePct)}%)`;
              }

              if (group.finalKind === "hp") {
                formula =
                  `${finalPrimaryValue(calculated.stats.maxHpFlat)} × ` +
                  `(1 + ${finalPrimaryValue(calculated.stats.maxHpPct)}%)`;
              }

              return `
                <div class="build-stat-row build-stat-result-row">
                  <span class="build-stat-name">
                    ${escapeHtml(group.finalLabel)}
                    <small>${escapeHtml(formula)}</small>
                  </span>
                  <span class="build-stat-base">—</span>
                  <span class="build-stat-build">—</span>
                  <span class="build-stat-items">—</span>
                  <span class="build-stat-total">
                    <strong>${escapeHtml(finalPrimaryValue(value))}</strong>
                  </span>
                </div>
              `;
            })()
          : "";

      return `
        <section class="build-stat-group">
          <div class="build-stat-group-title">${group.title}</div>

          <div class="build-stat-source-head" aria-hidden="true">
            <span>Statystyka</span>
            <span>Baza</span>
            <span>Build</span>
            <span>Itemy</span>
            <span>Razem</span>
          </div>

          <div class="build-stat-grid">
            ${
              group.levelHpRow && !usesCombatStart
                ? `
                  <div class="build-stat-row build-stat-level-hp-row">
                    <span class="build-stat-name">
                      HP za poziom
                      <small>
                        ${escapeHtml(String(calculated.characterLevel))} × 5 HP${calculated.characterLevelProvided ? "" : " · poziom nieuzupełniony (tymczasowo minimum buildu)"}
                      </small>
                    </span>
                    <span class="build-stat-base">—</span>
                    <span class="build-stat-build">
                      ${escapeHtml(
                        sourceValue(
                          "maxHpFlat",
                          calculated.characterLevel * 5
                        )
                      )}
                    </span>
                    <span class="build-stat-items">—</span>
                    <span class="build-stat-total">
                      <strong>
                        ${escapeHtml(
                          sourceValue(
                            "maxHpFlat",
                            calculated.characterLevel * 5
                          )
                        )}
                      </strong>
                    </span>
                  </div>
                `
                : ""
            }
            ${group.keys.filter(key=>!usesCombatStart || !["attackFlat","attackPct","defenseFlat","defensePct","maxHpFlat","maxHpPct"].includes(key)).map(key => `
              <div class="build-stat-row">
                <span class="build-stat-name">${escapeHtml(BUILD_STAT_META[key][0])}</span>
                <span class="build-stat-base">${escapeHtml(sourceValue(key,baseStats[key] || 0,true))}</span>
                <span class="build-stat-build">${escapeHtml(sourceValue(key,buildContribution[key] || 0))}</span>
                <span class="build-stat-items">${escapeHtml(sourceValue(key,itemStats[key] || 0,true))}</span>
                <span class="build-stat-total">${totalValueHtml(key)}</span>
              </div>
            `).join("")}
            ${finalRow}
          </div>
        </section>
      `;
    }).join("");

    const dynamicAttackPerTurn =
      extras.dynamic.filter(
        item =>
          item &&
          item.type ===
            "attackPctPerTurn" &&
          Number(item.amount)
      );

    const dynamicAttackPerTurnTotal =
      dynamicAttackPerTurn.reduce(
        (sum,item) =>
          sum +
          (Number(item.amount) || 0),
        0
      );

    const dynamicHtml =
      dynamicAttackPerTurnTotal
        ? (() => {
            const maxTurns = 15;

            const maxBonus =
              buildStatNumber(
                dynamicAttackPerTurnTotal *
                maxTurns
              );

            const rows =
              Array.from(
                {length:maxTurns},
                (_,index) => {
                  const turn =
                    index + 1;

                  const turnBonus =
                    buildStatNumber(
                      dynamicAttackPerTurnTotal *
                      turn
                    );

                  const totalAttackPct =
                    buildStatNumber(
                      (Number(
                        calculated.stats.attackPct
                      ) || 0) +
                      turnBonus
                    );

                  const turnAttack =
                    buildStatNumber(
                      (Number(
                        calculated.stats.attackFlat
                      ) || 0) *
                      (
                        1 +
                        totalAttackPct /
                        100
                      )
                    );

                  return `
                    <tr>
                      <td>${turn}</td>
                      <td>+${escapeHtml(finalPrimaryValue(turnBonus))}%</td>
                      <td>${escapeHtml(finalPrimaryValue(totalAttackPct))}%</td>
                      <td><strong>${escapeHtml(finalPrimaryValue(turnAttack))}</strong></td>
                    </tr>
                  `;
                }
              ).join("");

            const sourceText =
              dynamicAttackPerTurn
                .map(item => item.text)
                .join(" + ");

            return `
              <section class="build-stat-group build-stat-extra">
                <div class="build-stat-group-title">
                  📈 Bonusy narastające z perków
                </div>

                <div class="build-stat-extra-list">
                  <div>
                    • ${escapeHtml(sourceText)}
                    <strong>
                      (maks. +${escapeHtml(finalPrimaryValue(maxBonus))}% w 15. turze)
                    </strong>
                  </div>
                </div>

                <details style="margin-top:10px">
                  <summary style="cursor:pointer;font-weight:700">
                    Pokaż przeliczenie tur 1–15
                  </summary>

                  <div style="overflow-x:auto;margin-top:8px">
                    <table style="width:100%;border-collapse:collapse;text-align:right">
                      <thead>
                        <tr>
                          <th style="text-align:left;padding:6px">Tura</th>
                          <th style="padding:6px">Bonus</th>
                          <th style="padding:6px">Łączny Atak %</th>
                          <th style="padding:6px">Atak po przeliczeniu</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${rows}
                      </tbody>
                    </table>
                  </div>
                </details>
              </section>
            `;
          })()
        : "";

    const conditionalHtml = extras.conditional.length
      ? `
        <section class="build-stat-group build-stat-extra">
          <div class="build-stat-group-title">⚡ Bonusy warunkowe z perków</div>
          <div class="build-stat-extra-list">
            ${extras.conditional.map(text=>`<div>• ${escapeHtml(text)}</div>`).join("")}
          </div>
        </section>
      `
      : "";

    const specialHtml = extras.special.length
      ? `
        <section class="build-stat-group build-stat-extra">
          <div class="build-stat-group-title">✨ Efekty specjalne</div>
          <div class="build-stat-extra-list">
            ${extras.special.map(text=>`<div>• ${escapeHtml(text)}</div>`).join("")}
          </div>
        </section>
      `
      : "";

    return groupsHtml + dynamicHtml + conditionalHtml + specialHtml;
  }

  function renderBuildStats() {
    const host = el("build-stats");
    if (!host) return;
    host.innerHTML = buildStatsHtml(buildState);
    buildRenderSetupSteps();
  }

  function buildRenderSetupSteps() {
    const host=el("build-setup-steps");
    if (!host) return;
    const profile=buildProfileStats(buildState);
    const hasBuild=buildPointsUsed()>0;
    const hasBonuses=Boolean(profile.bonusesConfirmed);
    const hasCombat=Boolean(profile.provided?.combatAttack && profile.provided?.combatDefense && profile.provided?.combatHp);
    const card=(step,title,ready,text)=>`<button type="button" class="build-setup-step ${ready?"ready":""}" data-build-setup-open="${step}"><span class="build-setup-step-number">${ready?"✓":step}</span><span><strong>${title}</strong><small>${text}</small></span><span class="build-setup-step-state">${ready?"Gotowe":"Uzupełnij"}</span>${ready?"":'<span class="build-setup-attention" aria-label="Wymaga uzupełnienia">!</span>'}</button>`;
    host.innerHTML=`<div class="build-setup-title"><strong>🥊 Przygotuj build do symulatora</strong><span class="muted">Uzupełnij trzy kroki. Zielone karty oznaczają gotowość.</span></div><div class="build-setup-grid">${card(1,"Build",hasBuild,hasBuild?`${buildPointsUsed()} pkt · poziom ${buildRequiredLevel()}`:"Wklej „Kopiuj build” z gry")}${card(2,"Bonusy PvP",hasBonuses,hasBonuses?`${(buildState.bonuses||[]).length} rozpoznanych bonusów`:"Wklej „Łączne bonusy PvP”")}${card(3,"Start walki",hasCombat,hasCombat?`${profile.combatAttack} ATK · ${profile.combatDefense} DEF · ${profile.combatHp} HP`:"Przepisz trzy statystyki z walki")}</div>`;
    host.querySelectorAll("[data-build-setup-open]").forEach(button=>button.addEventListener("click",()=>{
      const step=String(button.dataset.buildSetupOpen||"");
      const dialog=el(`build-setup-${step=== "1" ? "build" : step === "2" ? "bonuses" : "combat"}-dialog`);
      if (!dialog) return;
      if (step==="1") el("build-setup-build-input").value=el("build-game-string")?.value||"";
      if (step==="2") el("build-setup-bonuses-input").value=el("build-bonus-text")?.value||"";
      if (step==="3") { el("build-setup-combat-attack").value=profile.provided?.combatAttack?profile.combatAttack:""; el("build-setup-combat-defense").value=profile.provided?.combatDefense?profile.combatDefense:""; el("build-setup-combat-hp").value=profile.provided?.combatHp?profile.combatHp:""; }
      dialog.showModal();
    }));
    experimentalUiRefreshAttention();
  }


  function buildEmptyState() {
    return {
      id:"",
      level:1,
      attributes:{
        strength:0,
        endurance:0,
        agility:0,
        vitality:0,
        precision:0
      },
      perks:{
        strength:{},
        endurance:{},
        agility:{},
        vitality:{},
        precision:{}
      },
      name:"",
      description:"",
      profile:{
        attack:1,
        defense:1,
        baseHp:100,
        petHp:0,
        eqHp:0,
        combatAttack:0,
        combatDefense:0,
        combatHp:0,
        breakthroughs:[{key:"",tier:0},{key:"",tier:0},{key:"",tier:0}],
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:false,combatDefense:false,combatHp:false},
        bonusesConfirmed:false
      },
      bonuses:[],
      statCaps:{},
      bonusText:""
    };
  }

  let buildState = buildEmptyState();
  let buildEditingExisting = false;
  let buildActiveAttr = "";
  let buildPublicItems = [];
  let buildMyItems = [];
  let buildPrivatePreviewItems = [];
  let buildListsLoaded = false;
  let buildListsFetchedAt = 0;
  let buildListsFetchInFlight = null;
  const BUILD_LISTS_TTL_MS = 5 * 60 * 1000;

  function buildPointsUsed() {
    return BUILD_ATTR_ORDER.reduce(
      (sum,keyName) => sum + (Number(buildState.attributes[keyName]) || 0),
      0
    );
  }

  function buildRequiredLevel() {
    return Math.max(1,Math.ceil(buildPointsUsed()/2));
  }

  function buildAvailableTierCount(attrKey) {
    return Math.min(
      10,
      Math.floor((Number(buildState.attributes[attrKey]) || 0) / 5)
    );
  }


  function buildOfficialStringFrom(source) {
    const attrs = source && source.attributes ? source.attributes : {};
    const perks = source && source.perks ? source.perks : {};
    const values = BUILD_ATTR_ORDER.map(attrKey=>Math.max(0,Math.min(50,Math.trunc(Number(attrs[attrKey])||0))));
    const skillSegments = BUILD_ATTR_ORDER.map((attrKey,index)=>{
      const tierCount = Math.min(10,Math.floor(values[index]/5));
      const selected = perks[attrKey] || {};
      let out = "";
      for (let tier=1; tier<=tierCount; tier++) {
        const choice = selected[tier];
        out += choice === "A" || choice === "B" ? choice : "-";
      }
      return out;
    });
    return `${values.join("/")}:${skillSegments.join("/")}`;
  }

  function buildParseOfficialString(raw) {
    const text = String(raw || "").trim();
    if (!text) throw new Error("Wklej build z MenelWars.");
    const colon = text.indexOf(":");
    const attrPart = colon >= 0 ? text.slice(0,colon) : text;
    const skillPart = colon >= 0 ? text.slice(colon+1) : null;
    const attrParts = attrPart.split("/");
    if (attrParts.length !== 5) throw new Error("Część atrybutów musi mieć dokładnie 5 wartości STR/END/AGI/VIT/PRC.");

    const values = attrParts.map((value,index)=>{
      if (!/^\d+$/.test(String(value).trim())) throw new Error(`Atrybut ${index+1} nie jest liczbą całkowitą.`);
      const number = Number(value);
      if (!Number.isInteger(number) || number < 0 || number > 50) throw new Error(`Atrybut ${index+1} musi być w zakresie 0–50.`);
      return number;
    });

    let skillSegments = ["","","","",""];
    if (skillPart !== null) {
      skillSegments = skillPart.split("/");
      if (skillSegments.length !== 5) throw new Error("Po dwukropku musi być dokładnie 5 segmentów perków rozdzielonych znakiem /.");
    }

    const perks = {};
    BUILD_ATTR_ORDER.forEach((attrKey,index)=>{
      perks[attrKey] = {};
      const segment = String(skillSegments[index] || "").toUpperCase();
      const available = Math.min(10,Math.floor(values[index]/5));
      if (!/^[AB-]*$/.test(segment)) throw new Error(`Perki ${BUILD_ATTRS[attrKey].name}: dozwolone są tylko A, B i -.`);
      if (segment.length > available) throw new Error(`Perki ${BUILD_ATTRS[attrKey].name}: segment ma ${segment.length} wyborów, ale atrybut ${values[index]} odblokowuje tylko ${available}.`);
      [...segment].forEach((choice,tierIndex)=>{
        if (choice === "A" || choice === "B") perks[attrKey][tierIndex+1] = choice;
      });
    });

    const attributes = {};
    BUILD_ATTR_ORDER.forEach((attrKey,index)=>{ attributes[attrKey] = values[index]; });
    return {attributes,perks,official:buildOfficialStringFrom({attributes,perks})};
  }

  function buildImportOfficialString() {
    const status = el("build-game-string-status");
    try {
      const parsed = buildParseOfficialString(el("build-game-string")?.value || "");
      buildState.attributes = parsed.attributes;
      buildState.perks = parsed.perks;
      buildActiveAttr = "";
      if (el("build-game-string")) el("build-game-string").value = buildOfficialStringFrom(buildState);
      if (status) status.textContent = `✅ Import poprawny. Rozdano ${buildPointsUsed()} pkt · wymagany poziom ${buildRequiredLevel()}.`;
      renderBuildEditor();
      if (el("build-skill-editor")) el("build-skill-editor").hidden = true;
    } catch (err) {
      if (status) status.textContent = "❌ " + (err && err.message ? err.message : "Nie udało się zaimportować buildu.");
    }
  }

  async function buildCopyOfficialString() {
    const status = el("build-game-string-status");
    const value = buildOfficialStringFrom(buildState);
    if (el("build-game-string")) el("build-game-string").value = value;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const input = el("build-game-string");
        input?.focus();
        input?.select();
        if (!document.execCommand("copy")) throw new Error("Schowek niedostępny");
      }
      if (status) status.textContent = "✅ Skopiowano oficjalny format buildu.";
    } catch (err) {
      if (status) status.textContent = "⚠️ Nie udało się użyć schowka — ciąg do skopiowania jest w polu powyżej.";
    }
  }


  function buildSelectedSkillCount(attrKey) {
    const perks = buildState.perks[attrKey] || {};
    return Object.keys(perks).filter(
      tier => perks[tier] === "A" || perks[tier] === "B"
    ).length;
  }

  function buildCleanLockedPerks(attrKey) {
    const available = buildAvailableTierCount(attrKey);
    const perks = buildState.perks[attrKey] || {};
    Object.keys(perks).forEach(tier => {
      if (Number(tier) > available) delete perks[tier];
    });
  }

  function buildSetAttribute(attrKey,nextValue) {
    const current = Number(buildState.attributes[attrKey]) || 0;
    let next = Math.max(0,Math.min(50,Number(nextValue) || 0));

    buildState.attributes[attrKey] = next;
    buildCleanLockedPerks(attrKey);
    renderBuildEditor();
  }

  function renderBuildEditor() {
    const host = el("build-attributes");
    if (!host) return;

    const used = buildPointsUsed();
    buildState.level = buildRequiredLevel();

    el("build-points-used").textContent = used;
    el("build-required-level").textContent = buildState.level;


    host.innerHTML = BUILD_ATTR_ORDER.map(attrKey => {
      const attr = BUILD_ATTRS[attrKey];
      const value = Number(buildState.attributes[attrKey]) || 0;
      const available = Math.min(10,Math.floor(value/5));
      const selected = buildSelectedSkillCount(attrKey);

      return `
        <article class="build-attr-card" data-attr="${attrKey}">
          <div class="build-attr-main" data-build-open-attr="${attrKey}">
            <div class="build-attr-title">
              <div class="build-attr-icon">${attr.icon}</div>
              <div>
                <div class="build-attr-name">${escapeHtml(attr.name)}</div>
                <div class="build-attr-sub">
                  ${escapeHtml(attr.description)} · Skille ${selected}/${available}
                </div>
              </div>
            </div>
            <div class="build-attr-controls">
              <button class="build-step-btn" type="button" data-build-minus="${attrKey}" ${value<=0?"disabled":""}>−</button>
              <span class="build-attr-value">${value}</span>
              <button class="build-step-btn" type="button" data-build-plus="${attrKey}" ${value>=50?"disabled":""}>＋</button>
            </div>
          </div>
        </article>
      `;
    }).join("");

    host.querySelectorAll("[data-build-minus]").forEach(button=>{
      button.addEventListener("click",event=>{
        event.stopPropagation();
        const attrKey = button.dataset.buildMinus;
        buildSetAttribute(attrKey,(Number(buildState.attributes[attrKey])||0)-1);
      });
    });

    host.querySelectorAll("[data-build-plus]").forEach(button=>{
      button.addEventListener("click",event=>{
        event.stopPropagation();
        const attrKey = button.dataset.buildPlus;
        buildSetAttribute(attrKey,(Number(buildState.attributes[attrKey])||0)+1);
      });
    });

    host.querySelectorAll("[data-build-open-attr]").forEach(card=>{
      card.addEventListener("click",()=>{
        buildActiveAttr = card.dataset.buildOpenAttr;
        renderBuildSkillEditor();
      });
    });

    if (buildActiveAttr) renderBuildSkillEditor();
    renderBuildStats();
    renderBuildAccountState();
  }

  function renderBuildSkillEditor() {
    const host = el("build-skill-editor");
    if (!host || !buildActiveAttr || !BUILD_ATTRS[buildActiveAttr]) {
      if (host) host.hidden = true;
      return;
    }

    const attrKey = buildActiveAttr;
    const attr = BUILD_ATTRS[attrKey];
    const value = Number(buildState.attributes[attrKey]) || 0;
    const available = buildAvailableTierCount(attrKey);
    const selected = buildSelectedSkillCount(attrKey);

    host.hidden = false;
    host.innerHTML = `
      <div class="build-skill-head">
        <div>
          <strong>${attr.icon} ${escapeHtml(attr.name)}</strong>
          <div class="muted">Poziom ${value} · Skille ${selected}/${available}</div>
        </div>
        <button id="build-close-skills" type="button" class="secondary-btn">← Wróć do atrybutów</button>
      </div>

      <div class="build-tier-grid">
        ${attr.perks.map((pair,index)=>{
          const tier = index + 1;
          const required = tier * 5;
          const unlocked = value >= required;
          const current = (buildState.perks[attrKey] || {})[tier] || "";
          const optionA = pair[0];
          const optionB = pair[1];

          const perkButton = (letter,perk)=>`
            <button
              type="button"
              class="build-perk ${current===letter?"selected":""} ${unlocked?"":"locked"}"
              data-build-perk-tier="${tier}"
              data-build-perk-choice="${letter}"
              ${unlocked?"":"disabled"}
            >
              <strong>${letter} · ${escapeHtml(perk[0])}</strong>
              <small>${escapeHtml(perk[1])}</small>
            </button>
          `;

          return `
            <div class="build-tier-row ${unlocked?"":"locked"}">
              <div class="build-tier-number"><b>${tier}</b><span>Lvl ${required}</span></div>
              ${perkButton("A",optionA)}
              ${perkButton("B",optionB)}
            </div>
          `;
        }).join("")}
      </div>
    `;

    el("build-close-skills")?.addEventListener("click",()=>{
      buildActiveAttr = "";
      host.hidden = true;
    });

    host.querySelectorAll("[data-build-perk-tier]").forEach(button=>{
      button.addEventListener("click",()=>{
        const tier = Number(button.dataset.buildPerkTier);
        const choice = button.dataset.buildPerkChoice;
        if ((Number(buildState.attributes[attrKey])||0) < tier*5) return;

        const perks = buildState.perks[attrKey];
        perks[tier] = perks[tier] === choice ? "" : choice;
        if (!perks[tier]) delete perks[tier];

        renderBuildEditor();
      });
    });
  }

  function renderBuildAccountState(options={}) {
    const privateButton = el("build-save-private");
    const publicButton = el("build-share-public");
    const guestRow = el("build-guest-author-row");
    const hint = el("build-account-hint");
    if (!privateButton || !publicButton || !guestRow || !hint) return;

    const checking = Boolean(options.checking);
    const accountNick = cachedAccountNick();

    if (checking) {
      privateButton.hidden = true;
      guestRow.hidden = true;
      publicButton.classList.add("build-full-action");
      hint.className = "submit-info";
      hint.innerHTML = "⏳ Sprawdzam zalogowane konto...";
      return;
    }

    privateButton.hidden = !accountNick;
    guestRow.hidden = Boolean(accountNick);
    publicButton.classList.toggle("build-full-action",!accountNick);
    publicButton.disabled = false;

    if (accountNick) {
      hint.className = "submit-info known-recipe";
      hint.innerHTML =
        `👤 Zalogowano jako <b>${escapeHtml(accountNick)}</b>. Możesz zapisać build prywatnie albo go udostępnić.`;
    } else {
      hint.className = "submit-info unknown-recipe";
      hint.innerHTML =
        `🌍 Kreator działa bez konta. Bez logowania możesz udostępnić build publicznie. Prywatny zapis jest dostępny po zalogowaniu.`;
    }
  }

  function buildReadProfileInputs() {
    const rawValue = id => String(el(id)?.value ?? "").trim();
    const readPositive = (id,fallback) => {
      const value = Number(rawValue(id));
      return Number.isFinite(value) && value >= 1
        ? buildStatNumber(value)
        : fallback;
    };
    const validPositiveInput = id => {
      const raw = rawValue(id);
      const value = Number(raw);
      return raw !== "" && Number.isFinite(value) && value >= 1;
    };
    buildState.profile = {
      // Zachowujemy stare pola jako bezpieczny fallback dla wcześniej
      // zapisanych buildów, ale nowe buildy używają trzech statystyk walki.
      attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
      combatAttack:readPositive("build-combat-attack",0),
      combatDefense:readPositive("build-combat-defense",0),
      combatHp:readPositive("build-combat-hp",0),
      provided:{
        attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,
        combatAttack:validPositiveInput("build-combat-attack"),
        combatDefense:validPositiveInput("build-combat-defense"),
        combatHp:validPositiveInput("build-combat-hp")
      },
      bonusesConfirmed:Boolean(buildState.profile && buildState.profile.bonusesConfirmed),
      breakthroughs:buildReadBreakthroughInputs()
    };

    return buildState.profile;
  }

  function buildWriteProfileInputs(profile) {
    const clean = buildProfileStats({profile});
    const provided = clean.provided || {};
    const setValue = (id,keyName,value) => {
      const input = el(id);
      if (input) input.value = provided[keyName] ? value : "";
    };

    setValue("build-combat-attack","combatAttack",clean.combatAttack);
    setValue("build-combat-defense","combatDefense",clean.combatDefense);
    setValue("build-combat-hp","combatHp",clean.combatHp);
    buildRenderBreakthroughInputs(clean.breakthroughs);
  }

  function buildReadBreakthroughInputs() {
    return [0,1,2].map(index=>({
      key:String(el(`build-breakthrough-${index}-key`)?.value||""),
      tier:Number(el(`build-breakthrough-${index}-tier`)?.value)||0
    })).map(row=>buildNormalizeBreakthroughs([row])[0]);
  }

  function buildRenderBreakthroughInputs(value) {
    const host=el("build-breakthrough-slots");
    if (!host) return;
    const rows=buildNormalizeBreakthroughs(value);
    const options=['<option value="">Brak programu</option>'].concat(
      Object.entries(BUILD_BREAKTHROUGHS).map(([key,item])=>`<option value="${key}">${escapeHtml(item.name)}</option>`)
    ).join("");
    host.innerHTML=rows.map((row,index)=>`<div class="build-breakthrough-slot"><strong>Slot ${index+1}</strong><label><span>Program</span><select id="build-breakthrough-${index}-key">${options}</select></label><label><span>Tier</span><select id="build-breakthrough-${index}-tier">${[1,2,3,4,5].map(tier=>`<option value="${tier}">Tier ${["I","II","III","IV","V"][tier-1]}</option>`).join("")}</select></label></div>`).join("");
    rows.forEach((row,index)=>{
      const keyInput=el(`build-breakthrough-${index}-key`);
      const tierInput=el(`build-breakthrough-${index}-tier`);
      if (keyInput) keyInput.value=row.key;
      if (tierInput) tierInput.value=String(row.tier||1);
      if (tierInput) tierInput.disabled=!row.key;
    });
    const refresh=()=>{
      const current=buildReadBreakthroughInputs();
      if (!buildState.profile || typeof buildState.profile!=="object") buildState.profile=buildEmptyState().profile;
      buildState.profile.breakthroughs=current;
      rows.forEach((unused,index)=>{const tierInput=el(`build-breakthrough-${index}-tier`);if(tierInput) tierInput.disabled=!current[index].key;});
      const active=current.filter(row=>row.key);
      const status=el("build-breakthrough-status");
      if (status) status.innerHTML=active.length
        ? active.map(row=>{const item=BUILD_BREAKTHROUGHS[row.key];return `<b>${escapeHtml(item.name)} · Tier ${["I","II","III","IV","V"][row.tier-1]}</b> — ${escapeHtml(item.effect)} (${item.values[row.tier-1]}%)`;}).join("<br>")
        : "Brak aktywnych Przełamań.";
    };
    host.querySelectorAll("select").forEach(input=>input.addEventListener("change",refresh));
    refresh();
  }


  function buildPayload(isPublic) {
    const accountNick = cachedAccountNick();
    const guestAuthor = el("build-guest-author")?.value.trim() || "";
    const name = el("build-name")?.value.trim() || "";
    const description = el("build-description")?.value.trim() || "";

    buildState.name = name;
    buildState.description = description;
    buildReadProfileInputs();

    return {
      action:"buildSave",
      nonce:makeRecipeNonce(),
      sessionToken:playerAccountSessionToken(),
      id:buildEditingExisting ? (buildState.id || "") : "",
      public:Boolean(isPublic),
      authorNick:accountNick || guestAuthor,
      name,
      description,
      level:buildRequiredLevel(),
      attributes:buildState.attributes,
      perks:buildState.perks,
      profile:Object.assign({},buildState.profile),
      bonuses:Array.isArray(buildState.bonuses) ? buildState.bonuses : [],
      statCaps:buildNormalizeDynamicStatCaps(buildState.statCaps || {})
    };
  }

  async function buildPostAction(payload) {
    if (!backendConfigured()) throw new Error("Backend nie jest skonfigurowany.");

    const hasAccount=Boolean(playerAccountSessionToken());
    const token=hasAccount ? await cloudflareEnsureSession() : "";
    if (payload.action === "buildDelete") {
      return cloudflareApi(`/builds/${encodeURIComponent(payload.id)}/delete`,{
        method:"POST",
        token,
        body:{requestId:payload.nonce}
      });
    }
    const body=Object.assign({},payload,{requestId:payload.nonce});
    delete body.action;
    delete body.sessionToken;
    return cloudflareApi("/builds",{method:"POST",token,body});
  }

  function buildValidateBeforeSave(isPublic) {
    const status = el("build-save-status");
    const name = el("build-name")?.value.trim() || "";
    const accountNick = cachedAccountNick();
    const guestAuthor = el("build-guest-author")?.value.trim() || "";

    if (!name) {
      status.textContent = "Podaj nazwę buildu.";
      return false;
    }

    if (!isPublic && !accountNick) {
      status.textContent = "Prywatny build wymaga zalogowanego konta.";
      return false;
    }

    return true;
  }

  async function saveBuild(isPublic) {
    const status = el("build-save-status");
    const button = isPublic ? el("build-share-public") : el("build-save-private");
    if (!buildValidateBeforeSave(isPublic)) return;

    const payload = buildPayload(isPublic);
    button.disabled = true;
    status.textContent = isPublic ? "Udostępniam build..." : "Zapisuję build prywatnie...";

    criticalOperationStart(
      isPublic ? "🌐 Udostępniam build…" : "💾 Zapisuję build…",
      "Zapis uruchomiony — po krótkiej chwili możesz dalej edytować formularz."
    );

    let overlayReleased = false;
    const releaseOverlay = () => {
      if (overlayReleased) return;
      overlayReleased = true;
      criticalOperationFinish();
    };
    const releaseTimer = setTimeout(() => {
      status.textContent = "⌛ Zapis buildu trwa w tle. Możesz dalej przeglądać narzędzie.";
      releaseOverlay();
    }, 700);

    try {
      const result = await buildPostAction(payload);

      if (buildEditingExisting) {
        buildState.id =
          result.build && result.build.id
            ? result.build.id
            : buildState.id;
      } else {
        // Zwykły kreator tworzy nowy rekord przy każdym zapisie.
        // Edycja istniejącego buildu jest możliwa tylko po wejściu przez
        // „✏️ Edytuj mój build”.
        buildState.id = "";
      }

      status.textContent = buildEditingExisting
        ? (
            isPublic
              ? "✅ Zapisany build został zaktualizowany i jest publiczny."
              : "✅ Zapisany build został zaktualizowany jako prywatny."
          )
        : (
            isPublic
              ? "✅ Utworzono nowy publiczny build."
              : "✅ Utworzono nowy prywatny build."
          );

      const primary=buildFinalPrimaryStats(buildCalculateStats(buildState));
      const values=Object.values(buildState.attributes || {}).map(Number);
      const fiftyAttr=values.some(value=>value>=50);
      const monoTree=BUILD_ATTR_ORDER.some(attrKey=>{
        if (Number(buildState.attributes?.[attrKey]) < 50) return false;
        const picks=Object.values(buildState.perks?.[attrKey] || {});
        return picks.length===10 && (picks.every(x=>x==="A") || picks.every(x=>x==="B"));
      });
      achievementTrack(["pvp_build",isPublic?"pvp_public_build":"",primary.hp>=2000?"pvp_hp_2000":"",primary.attack>=1000?"pvp_attack_1000":"",primary.defense>=1000?"pvp_defense_1000":"",fiftyAttr?"pvp_stat_50":"",monoTree?"pvp_tree_single":"",buildRequiredLevel()>=50?"pvp_level_50":""].filter(Boolean));

      await fetchBuildLists(true);
    } catch (err) {
      status.textContent = "❌ " + (err && err.message ? err.message : "Nie udało się zapisać buildu.");
    } finally {
      button.disabled = false;
      clearTimeout(releaseTimer);
      releaseOverlay();
    }
  }

  function buildNormalizeServerItem(item) {
    return {
      id:String(item && item.id || ""),
      name:String(item && item.name || ""),
      description:String(item && item.description || ""),
      authorNick:String(item && item.authorNick || ""),
      ownerNick:String(item && item.ownerNick || ""),
      public:Boolean(item && item.public),
      level:Math.max(1,Number(item && item.level) || 1),
      attributes:Object.assign(buildEmptyState().attributes,item && item.attributes || {}),
      perks:Object.assign(buildEmptyState().perks,item && item.perks || {}),
      profile:buildProfileStats(item || {}),
      bonuses:Array.isArray(item && item.bonuses) ? item.bonuses : [],
      statCaps:buildNormalizeDynamicStatCaps(
        item && item.statCaps
          ? item.statCaps
          : (item && item.profile && item.profile.statCaps ? item.profile.statCaps : {})
      ),
      updatedAt:String(item && item.updatedAt || "")
    };
  }

  function buildStableValue(value) {
    if (Array.isArray(value)) return value.map(buildStableValue);
    if (value && typeof value === "object") {
      return Object.keys(value).sort().reduce((result,key)=>{
        result[key]=buildStableValue(value[key]);
        return result;
      },{});
    }

    if (isPublic && !accountNick && !guestAuthor) {
      status.textContent = "Podaj nick autora przed udostępnieniem buildu.";
      return false;
    }
    return value;
  }

  function buildComparisonEntries(items) {
    return (Array.isArray(items) ? items : []).map(buildNormalizeServerItem).map(item=>[
      item.id,
      JSON.stringify(buildStableValue({
        name:item.name,
        description:item.description,
        authorNick:item.authorNick,
        ownerNick:item.ownerNick,
        public:item.public,
        level:item.level,
        attributes:item.attributes,
        perks:item.perks,
        profile:item.profile,
        bonuses:item.bonuses,
        statCaps:item.statCaps
      }))
    ]).sort((left,right)=>left[0].localeCompare(right[0]));
  }

  async function fetchBuildLists(force=false) {
    if (
      buildListsLoaded &&
      !force &&
      Date.now() - buildListsFetchedAt < BUILD_LISTS_TTL_MS
    ) {
      renderBuildLists();
      return true;
    }

    if (buildListsFetchInFlight) return buildListsFetchInFlight;

    const publicHost = el("build-public-list");
    if (publicHost && !buildListsLoaded) publicHost.innerHTML = `<div class="empty">Ładowanie buildów...</div>`;

    const token=playerAccountSessionToken();
    const sessionEpoch=playerAccountSessionEpoch;
    const requestPromise=(async()=>{ try {
      const cloudToken=token ? await cloudflareEnsureSession() : "";
      const result=await cloudflareApi("/builds",{token:cloudToken});

      if (!playerAccountSessionIsCurrent(token,sessionEpoch)) return false;

      if (!result || !result.ok) {
        throw new Error(result && result.error ? result.error : "Nie udało się pobrać buildów.");
      }

      buildPublicItems = Array.isArray(result.publicBuilds)
        ? result.publicBuilds.map(buildNormalizeServerItem)
        : [];
      buildMyItems = Array.isArray(result.myBuilds)
        ? result.myBuilds.map(buildNormalizeServerItem)
        : [];
      buildPrivatePreviewItems = Array.isArray(result.privatePreviewBuilds)
        ? result.privatePreviewBuilds.map(buildNormalizeServerItem)
        : [];
      buildListsLoaded = true;
      buildListsFetchedAt = Date.now();
      renderBuildLists();
      renderBuildAccountState();
      return true;
    } catch (err) {
      if (publicHost) {
        publicHost.innerHTML =
          `<div class="empty">❌ ${escapeHtml(err && err.message ? err.message : "Nie udało się pobrać buildów.")}</div>`;
      }
      return false;
    } finally {
      if (buildListsFetchInFlight===requestPromise) {
        buildListsFetchInFlight=null;
      }
    }})();
    buildListsFetchInFlight=requestPromise;
    return requestPromise;
  }


  const BUILD_PUBLIC_FILTER_INPUT_IDS = [
    "build-filter-query",
    "build-filter-level-min",
    "build-filter-level-max",
    "build-filter-sort",
    "build-filter-strength",
    "build-filter-endurance",
    "build-filter-agility",
    "build-filter-vitality",
    "build-filter-precision",
    "build-filter-attack",
    "build-filter-defense",
    "build-filter-hp",
    "build-filter-crit",
    "build-filter-armorpen",
    "build-filter-evasion",
    "build-filter-lifesteal",
    "build-filter-execute"
  ];

  function buildFilterNumber(id) {
    const raw = el(id)?.value;
    if (raw === undefined || raw === null || String(raw).trim() === "") return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  function buildPublicFilterState() {
    return {
      query:String(el("build-filter-query")?.value || "").trim().toLocaleLowerCase("pl-PL"),
      levelMin:buildFilterNumber("build-filter-level-min"),
      levelMax:buildFilterNumber("build-filter-level-max"),
      sort:String(el("build-filter-sort")?.value || "newest"),
      attrs:{
        strength:buildFilterNumber("build-filter-strength"),
        endurance:buildFilterNumber("build-filter-endurance"),
        agility:buildFilterNumber("build-filter-agility"),
        vitality:buildFilterNumber("build-filter-vitality"),
        precision:buildFilterNumber("build-filter-precision")
      },
      stats:{
        attackPct:buildFilterNumber("build-filter-attack"),
        defensePct:buildFilterNumber("build-filter-defense"),
        maxHpPct:buildFilterNumber("build-filter-hp"),
        critChance:buildFilterNumber("build-filter-crit"),
        armorPen:buildFilterNumber("build-filter-armorpen"),
        evasion:buildFilterNumber("build-filter-evasion"),
        lifesteal:buildFilterNumber("build-filter-lifesteal"),
        execute:buildFilterNumber("build-filter-execute")
      }
    };
  }

  function buildItemFilterStats(item) {
    // buildCalculateStats zwraca wartości efektywne po capie
    // i uwzględnia atrybuty, perki oraz zapisane bonusy dodatkowe.
    return buildCalculateStats(item).stats;
  }

  function buildFilteredPublicItems() {
    const filter = buildPublicFilterState();

    let result = buildPublicItems.filter(item => {
      if (filter.query) {
        const haystack =
          `${item.name || ""} ${item.authorNick || ""} ${item.description || ""}`
            .toLocaleLowerCase("pl-PL");
        if (!haystack.includes(filter.query)) return false;
      }

      const level = Number(item.level) || 1;
      if (filter.levelMin !== null && level < filter.levelMin) return false;
      if (filter.levelMax !== null && level > filter.levelMax) return false;

      const attrs = item.attributes || {};
      for (const [key,minValue] of Object.entries(filter.attrs)) {
        if (minValue !== null && (Number(attrs[key]) || 0) < minValue) return false;
      }

      const needsStats = Object.values(filter.stats).some(value => value !== null);
      if (needsStats) {
        const stats = buildItemFilterStats(item);
        for (const [key,minValue] of Object.entries(filter.stats)) {
          if (minValue !== null && (Number(stats[key]) || 0) < minValue) return false;
        }
      }

      return true;
    });

    const statForSort = item => buildItemFilterStats(item);

    result.sort((a,b) => {
      switch (filter.sort) {
        case "levelAsc":
          return (Number(a.level)||1) - (Number(b.level)||1) ||
            String(a.name||"").localeCompare(String(b.name||""),"pl");
        case "levelDesc":
          return (Number(b.level)||1) - (Number(a.level)||1) ||
            String(a.name||"").localeCompare(String(b.name||""),"pl");
        case "attack":
          return (statForSort(b).attackPct||0) - (statForSort(a).attackPct||0);
        case "defense":
          return (statForSort(b).defensePct||0) - (statForSort(a).defensePct||0);
        case "hp":
          return (statForSort(b).maxHpPct||0) - (statForSort(a).maxHpPct||0);
        case "crit":
          return (statForSort(b).critChance||0) - (statForSort(a).critChance||0);
        case "evasion":
          return (statForSort(b).evasion||0) - (statForSort(a).evasion||0);
        case "newest":
        default:
          return String(b.updatedAt||"").localeCompare(String(a.updatedAt||""));
      }
    });

    return result;
  }

  function renderPublicBuildList() {
    const publicHost = el("build-public-list");
    if (!publicHost) return;

    const filtered = buildFilteredPublicItems();
    const count = el("build-filter-count");

    if (count) {
      count.textContent =
        `Pokazano ${filtered.length} z ${buildPublicItems.length} publicznych buildów.`;
    }

    if (!buildPublicItems.length) {
      publicHost.innerHTML =
        `<div class="empty">Nie ma jeszcze publicznych buildów. Możesz dodać pierwszy.</div>`;
      return;
    }

    if (!filtered.length) {
      publicHost.innerHTML =
        `<div class="empty">🔎 Żaden publiczny build nie spełnia wybranych filtrów.</div>`;
      return;
    }

    publicHost.innerHTML =
      `<div class="build-card-list">${filtered.map(item=>buildCardHtml(item,false)).join("")}</div>`;

    publicHost.querySelectorAll("[data-build-open]").forEach(card=>{
      card.addEventListener("click",()=>{
        const id = card.dataset.buildOpen;
        const item = buildPublicItems.find(entry=>entry.id===id);
        if (item) showBuildViewer(item);
      });
    });
  }

  function clearBuildPublicFilters() {
    BUILD_PUBLIC_FILTER_INPUT_IDS.forEach(id=>{
      const input = el(id);
      if (!input) return;
      if (id === "build-filter-sort") input.value = "newest";
      else input.value = "";
    });
    renderPublicBuildList();
  }

  function setupBuildPublicFilters() {
    BUILD_PUBLIC_FILTER_INPUT_IDS.forEach(id=>{
      const input = el(id);
      if (!input) return;
      input.addEventListener(
        id === "build-filter-sort" ? "change" : "input",
        renderPublicBuildList
      );
    });

    el("build-filter-clear")?.addEventListener("click",clearBuildPublicFilters);
  }


  function buildCardHtml(item,isMine=false) {
    const attrs = item.attributes || {};
    const perkCount = BUILD_ATTR_ORDER.reduce((sum,keyName)=>{
      const perks = item.perks && item.perks[keyName] ? item.perks[keyName] : {};
      return sum + Object.keys(perks).filter(tier=>perks[tier]==="A" || perks[tier]==="B").length;
    },0);

    return `
      <article class="build-card" data-build-open="${escapeHtml(item.id)}" data-build-scope="${isMine?"mine":"public"}">
        <div class="build-card-head">
          <div>
            <div class="build-card-name">${escapeHtml(item.name || "Bez nazwy")}</div>
            <div class="build-card-meta">
              👤 ${escapeHtml(item.authorNick || "Anonim")} · lvl ${item.level} · ${perkCount} perków
              ${item.public ? " · 🌍 Publiczny" : " · 🔒 Prywatny"}
            </div>
          </div>
          <span>›</span>
        </div>
        ${item.description ? `<div class="build-card-desc">${escapeHtml(item.description)}</div>` : ""}
        <div class="build-card-attrs">
          <span>✊ ${Number(attrs.strength)||0}</span>
          <span>🛡️ ${Number(attrs.endurance)||0}</span>
          <span>👟 ${Number(attrs.agility)||0}</span>
          <span>📜 ${Number(attrs.vitality)||0}</span>
          <span>👓 ${Number(attrs.precision)||0}</span>
        </div>
      </article>
    `;
  }

  function renderBuildLists() {
    const publicHost = el("build-public-list");
    const myHost = el("build-my-list");
    const mySection = el("build-my-section");

    if (publicHost) {
      renderPublicBuildList();
    }

    const accountNick = cachedAccountNick();
    if (mySection) mySection.hidden = !accountNick || buildActiveTab!=="mine";

    if (myHost && accountNick) {
      myHost.innerHTML = buildMyItems.length
        ? `<div class="build-card-list">${buildMyItems.map(item=>buildCardHtml(item,true)).join("")}</div>`
        : `<div class="empty">Nie masz jeszcze zapisanych buildów.</div>`;
    }

    if (myHost) {
      myHost.querySelectorAll("[data-build-open]").forEach(card=>{
        card.addEventListener("click",()=>{
          const id = card.dataset.buildOpen;
          const item = buildMyItems.find(entry=>entry.id===id);
          if (item) showBuildViewer(item);
        });
      });
      const simulatedIncomplete=experimentalUiTest("buildIncomplete");
      experimentalUiMark('.build-card-list > [data-build-scope="mine"]:first-child',simulatedIncomplete?"suggestion":"",simulatedIncomplete?"Test: build wymaga uzupełnienia":"");
    }
    pvpPopulateSelectors();
  }

  function showBuildViewer(item) {
    const host = el("build-viewer");
    if (!host) return;

    const attrHtml = BUILD_ATTR_ORDER.map(attrKey=>{
      const attr = BUILD_ATTRS[attrKey];
      const value = Number(item.attributes && item.attributes[attrKey]) || 0;
      const perks = item.perks && item.perks[attrKey] ? item.perks[attrKey] : {};
      const picked = Object.keys(perks)
        .map(Number)
        .sort((a,b)=>a-b)
        .filter(tier=>perks[tier]==="A" || perks[tier]==="B")
        .map(tier=>{
          const choice = perks[tier];
          const perk = attr.perks[tier-1][choice==="A"?0:1];
          return `T${tier}${choice}: ${perk[0]}`;
        });

      return `
        <div class="build-viewer-attr">
          <strong>${attr.icon} ${escapeHtml(attr.name)} — ${value}</strong>
          <div class="build-viewer-perks">
            ${picked.length ? escapeHtml(picked.join(" · ")) : "Brak wybranych perków"}
          </div>
        </div>
      `;
    }).join("");

    const mine = Boolean(
      cachedAccountNick() &&
      normalizedPlayerNick(item.ownerNick) === normalizedPlayerNick(cachedAccountNick())
    );

    const hasImportedBonuses =
      Array.isArray(item.bonuses) &&
      item.bonuses.length > 0;

    host.hidden = false;
    host.innerHTML = `
      <div class="build-skill-head">
        <div>
          <strong>🛠 ${escapeHtml(item.name)}</strong>
          <div class="muted">
            👤 ${escapeHtml(item.authorNick || "Anonim")} · lvl ${item.level} · ${item.public ? "🌍 Publiczny" : "🔒 Prywatny"}
          </div>
        </div>
        <button id="build-viewer-close" type="button" class="secondary-btn">✕ Zamknij</button>
      </div>
      ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}
      <div class="build-viewer-attrs">${attrHtml}</div>

      <details class="content-accordion build-stats-accordion" open>
        <summary>
          <span>📊 Łączne statystyki buildu</span>
          <span class="accordion-chevron">⌄</span>
        </summary>
        <div class="content-accordion-body">
          <div class="build-stats">${buildStatsHtml(item)}</div>
        </div>
      </details>

      <div class="build-viewer-actions">
        <button id="build-copy-to-editor" type="button" class="primary-btn">📋 Użyj jako podstawy</button>
        ${
          hasImportedBonuses
            ? `<button id="build-copy-with-items" type="button" class="secondary-btn">📦 Kopiuj razem z itemami</button>`
            : ""
        }
        ${mine ? `<button id="build-edit-own" type="button" class="secondary-btn">✏️ Edytuj mój build</button>` : ""}
        ${mine ? `<button id="build-delete-own" type="button" class="danger-soft">🗑 Usuń</button>` : ""}
      </div>
      <div id="build-viewer-status" class="submit-status"></div>
    `;

    el("build-viewer-close")?.addEventListener("click",()=>{ host.hidden=true; });

    el("build-copy-to-editor")?.addEventListener("click",()=>{
      loadBuildIntoEditor(
        item,
        false,
        false
      );
      host.hidden = true;
      setBuildTab("editor",{noScroll:true});
      el("build-editor")?.scrollIntoView({behavior:"smooth",block:"start"});
    });

    el("build-copy-with-items")?.addEventListener("click",()=>{
      loadBuildIntoEditor(
        item,
        false,
        true
      );
      host.hidden = true;
      setBuildTab("editor",{noScroll:true});
      el("build-editor")?.scrollIntoView({behavior:"smooth",block:"start"});
    });

    el("build-edit-own")?.addEventListener("click",()=>{
      loadBuildIntoEditor(
        item,
        true,
        true
      );
      host.hidden = true;
      setBuildTab("editor",{noScroll:true});
      el("build-editor")?.scrollIntoView({behavior:"smooth",block:"start"});
    });

    el("build-delete-own")?.addEventListener("click",async()=>{
      if (!window.confirm(`Usunąć build „${item.name}”?`)) return;
      const status = el("build-viewer-status");
      const payload = {
        action:"buildDelete",
        nonce:makeRecipeNonce(),
        sessionToken:playerAccountSessionToken(),
        id:item.id
      };
      const publicBeforeDelete = buildPublicItems;
      const myBeforeDelete = buildMyItems;
      buildPublicItems = buildPublicItems.filter(entry=>entry.id !== item.id);
      buildMyItems = buildMyItems.filter(entry=>entry.id !== item.id);
      renderBuildLists();
      host.hidden = true;
      status.textContent = "Usuwanie...";
      criticalOperationStart(
        "🗑 Usuwam build…",
        "Build znika teraz, a potwierdzenie usunięcia trwa w tle."
      );
      let overlayReleased = false;
      const releaseOverlay = () => {
        if (overlayReleased) return;
        overlayReleased = true;
        criticalOperationFinish();
      };
      const releaseTimer = setTimeout(()=>{
        releaseOverlay();
      },700);
      try {
        await buildPostAction(payload);
        status.textContent = "✅ Build został usunięty.";
        host.hidden = true;
        invalidateAppCache("builds");
        await fetchBuildLists(true);
      } catch(err) {
        buildPublicItems = publicBeforeDelete;
        buildMyItems = myBeforeDelete;
        renderBuildLists();
        host.hidden = false;
        status.textContent = "❌ " + (err && err.message ? err.message : "Nie udało się usunąć buildu.");
      } finally {
        clearTimeout(releaseTimer);
        releaseOverlay();
      }
    });
  }

  function loadBuildIntoEditor(
    item,
    keepId=false,
    includeBonuses=true
  ) {
    const fresh = buildEmptyState();
    buildEditingExisting = Boolean(keepId);
    fresh.id = keepId ? String(item.id || "") : "";
    fresh.level = Math.max(1,Number(item.level)||1);
    fresh.name = keepId ? String(item.name||"") : `${String(item.name||"Build")} — kopia`;
    fresh.description = String(item.description||"");
    fresh.profile =
      (
        keepId ||
        includeBonuses
      )
        ? buildProfileStats(item || {})
        : Object.assign({},buildEmptyState().profile,{
            provided:Object.assign({},buildEmptyState().profile.provided)
          });

    fresh.bonuses =
      includeBonuses &&
      Array.isArray(item.bonuses)
        ? item.bonuses.map(entry=>Object.assign({},entry))
        : [];
    fresh.statCaps =
      (keepId || includeBonuses)
        ? buildNormalizeDynamicStatCaps(item.statCaps || {})
        : {};
    fresh.bonusText = "";

    BUILD_ATTR_ORDER.forEach(attrKey=>{
      fresh.attributes[attrKey] = Math.max(0,Math.min(50,Number(item.attributes && item.attributes[attrKey])||0));
      const srcPerks = item.perks && item.perks[attrKey] ? item.perks[attrKey] : {};
      fresh.perks[attrKey] = {};
      Object.keys(srcPerks).forEach(tier=>{
        const choice = srcPerks[tier];
        if ((choice==="A" || choice==="B") && Number(tier)<=10) {
          fresh.perks[attrKey][tier] = choice;
        }
      });
    });

    buildState = fresh;
    buildActiveAttr = "";
    el("build-name").value = fresh.name;
    el("build-description").value = fresh.description;
    buildWriteProfileInputs(fresh.profile);
    if (el("build-bonus-text")) el("build-bonus-text").value = "";
    buildRenderBonusPreview();
    el("build-save-status").textContent = keepId
      ? "✏️ Tryb edycji: kolejne zapisanie zaktualizuje ten konkretny build."
      : (
          includeBonuses
            ? "📦 Skopiowano build razem z itemami. Zapis utworzy nowy build."
            : "📋 Skopiowano atrybuty i perki bez danych autora. Uzupełnij trzy kroki nad kreatorem: build, własne bonusy PvP oraz statystyki startowe w walce."
        );
    renderBuildEditor();
    el("build-skill-editor").hidden = true;
  }

  function newBuild() {
    buildState = buildEmptyState();
    buildEditingExisting = false;
    buildActiveAttr = "";
    el("build-name").value = "";
    el("build-description").value = "";
    buildWriteProfileInputs(buildState.profile);
    if (el("build-bonus-text")) el("build-bonus-text").value = "";
    if (el("build-bonus-status")) el("build-bonus-status").textContent = "";
    buildRenderBonusPreview();
    el("build-save-status").textContent = "";
    el("build-skill-editor").hidden = true;
    renderBuildEditor();
  }


  // ============================================================
  // OGRÓD v20.94 — natychmiastowa synchronizacja pól + ręczny czas startu
  // ============================================================

  const GARDEN_LOCAL_KEY = "menelwars_garden_plots_v1";
  const GARDEN_PLOT_VIEW_KEY = "menelwars_garden_plot_view_v1";
  let gardenData = {active:[],results:[],phases:[],plants:["Cebula"],maxPlots:4};
  let gardenSelectedPlot = 1;
  let gardenPlotViewCount = [4,6,8].includes(Number(localStorage.getItem(GARDEN_PLOT_VIEW_KEY))) ? Number(localStorage.getItem(GARDEN_PLOT_VIEW_KEY)) : 4;
  let gardenResultsSelectedPlant = "";
  let gardenLiveRefreshInFlight = null;
  let gardenDataFetchedAt = 0;
  let gardenLastRenderSignature = "";
  let gardenLastPlotStateSignature = "";
  let gardenLastPhaseToolsSignature = "";
  let gardenPendingPhase = null;
  let gardenEasterWaterSequence = [];
  let gardenEasterWaterStartedAt = 0;
  let gardenControlRenderTimer = null;
  let gardenDraftPlant = "Cebula";
  const GARDEN_AUTO_MODEL_VERSION = "AUTO52";
  const GARDEN_AUTO_MODEL_HOURS = 52;

  function gardenLoadLocalPlots() {
    try {
      const parsed = JSON.parse(localStorage.getItem(GARDEN_LOCAL_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function gardenSaveLocalPlots(value) {
    localStorage.setItem(GARDEN_LOCAL_KEY,JSON.stringify(value || {}));
  }

  function gardenSetLocalPlot(plot,item) {
    const all = gardenLoadLocalPlots();
    if (item) all[String(plot)] = item;
    else delete all[String(plot)];
    gardenSaveLocalPlots(all);
  }

  function gardenComboKey(item) {
    return [
      String(item && item.plant || ""),
      Math.round(Number(item && item.sun) || 0),
      Math.round(Number(item && item.water) || 0),
      (Math.round((Number(item && item.ph) || 0)*10)/10).toFixed(1)
    ].join("|");
  }

  function gardenFormatDuration(ms) {
    ms = Math.max(0,Number(ms) || 0);
    const totalMinutes = Math.floor(ms / 60000);
    const days = Math.floor(totalMinutes / 1440);
    const hours = Math.floor((totalMinutes % 1440) / 60);
    const minutes = totalMinutes % 60;
    const parts = [];
    if (days) parts.push(`${days} d`);
    if (days || hours) parts.push(`${hours} godz.`);
    parts.push(`${minutes} min`);
    return parts.join(" ");
  }

  function gardenFormatDeadline(timestamp) {
    const value=Number(timestamp)||0;
    if (!value) return "";
    return new Date(value).toLocaleString("pl-PL",{
      day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"
    });
  }

  function gardenClampValue(value,min,max,step,fallback) {
    let number = Number(value);
    if (!Number.isFinite(number)) number = Number(fallback);
    number = Math.max(min,Math.min(max,number));
    const precision = step < 1 ? 1 : 0;
    const rounded = Math.round(number/step)*step;
    return Number(rounded.toFixed(precision));
  }

  function gardenManualConfig(kind) {
    return {
      sun:{range:"garden-sun",input:"garden-sun-input",min:0,max:100,step:1,fallback:60},
      water:{range:"garden-water",input:"garden-water-input",min:0,max:100,step:1,fallback:50},
      ph:{range:"garden-ph",input:"garden-ph-input",min:0,max:14,step:0.1,fallback:7}
    }[kind] || null;
  }

  function gardenSyncManualInput(kind,source) {
    const config = gardenManualConfig(kind);
    if (!config) return;

    const range = el(config.range);
    const input = el(config.input);
    if (!range || !input) return;

    const raw = source === "range" ? range.value : input.value;
    const value = gardenClampValue(raw,config.min,config.max,config.step,range.value || config.fallback);
    range.value = String(value);
    input.value = kind === "ph" ? value.toFixed(1) : String(Math.round(value));
  }

  function gardenTrackWaterEasterEgg(value) {
    const endpoint=Number(value);
    if (endpoint!==1 && endpoint!==100) return;
    const now=Date.now();
    const expected=[1,100,1,100];
    if (gardenEasterWaterStartedAt && now-gardenEasterWaterStartedAt>30000) {
      gardenEasterWaterSequence=[];
      gardenEasterWaterStartedAt=0;
    }
    if (endpoint===expected[gardenEasterWaterSequence.length]) {
      if (!gardenEasterWaterSequence.length) gardenEasterWaterStartedAt=now;
      gardenEasterWaterSequence.push(endpoint);
      if (gardenEasterWaterSequence.length===expected.length) {
        gardenEasterWaterSequence=[];
        gardenEasterWaterStartedAt=0;
        achievementTrack(["easter_forgetful_watering"]);
      }
      return;
    }
    gardenEasterWaterSequence=endpoint===1 ? [1] : [];
    gardenEasterWaterStartedAt=endpoint===1 ? now : 0;
  }

  // Synchronizacja podczas wpisywania: pole liczbowe jest źródłem prawdy już
  // po każdym znaku. Dzięki temu suwak nigdy nie zostaje ze starą wartością.
  function gardenSyncManualInputLive(kind) {
    const config = gardenManualConfig(kind);
    if (!config) return;

    const range = el(config.range);
    const input = el(config.input);
    if (!range || !input) return;

    let raw = String(input.value == null ? "" : input.value).trim();

    // Minus nie jest dozwolony. Dotyczy też wartości wklejonych ze schowka.
    if (raw.startsWith("-")) {
      const value = config.min;
      range.value = String(value);
      input.value = kind === "ph" ? value.toFixed(1) : String(Math.round(value));
      gardenRenderComboStatus();
      return;
    }

    if (kind === "ph") {
      raw = raw.replace(/,/g,".").replace(/[^0-9.]/g,"");
      const dot = raw.indexOf(".");
      if (dot !== -1) {
        raw = raw.slice(0,dot+1) + raw.slice(dot+1).replace(/\./g,"");
        // pH w Ogrodzie ma dokładność 0,1 — nie przyjmujemy dalszych cyfr.
        raw = raw.slice(0,dot+2);
      }
      if (raw.startsWith(".")) raw = `0${raw}`;
      input.value = raw;
      if (!raw || raw === ".") return;

      const numericRaw = raw.endsWith(".") ? raw.slice(0,-1) : raw;
      const number = Number(numericRaw);
      if (!Number.isFinite(number)) return;

      const value = gardenClampValue(number,config.min,config.max,config.step,config.fallback);
      range.value = String(value);
      if (number > config.max || number < config.min) input.value = value.toFixed(1);
      gardenRenderComboStatus();
      return;
    }

    raw = raw.replace(/[^0-9]/g,"");
    input.value = raw;
    if (!raw) return;

    const number = Number(raw);
    if (!Number.isFinite(number)) return;
    const value = gardenClampValue(number,config.min,config.max,config.step,config.fallback);
    range.value = String(value);
    input.value = String(Math.round(value));
    gardenRenderComboStatus();
  }

  function gardenSyncAllManualInputs() {
    gardenSyncManualInput("sun","range");
    gardenSyncManualInput("water","range");
    gardenSyncManualInput("ph","range");
  }

  function gardenCommitAllManualInputs() {
    gardenSyncManualInput("sun","input");
    gardenSyncManualInput("water","input");
    gardenSyncManualInput("ph","input");
  }

  function gardenCurrentControls() {
    return {
      plant:el("garden-plant")?.value || "Cebula",
      sun:gardenClampValue(el("garden-sun")?.value,0,100,1,0),
      water:gardenClampValue(el("garden-water")?.value,0,100,1,0),
      ph:gardenClampValue(el("garden-ph")?.value,0,14,0.1,0)
    };
  }

  function gardenLocalDateTimeValue(ms) {
    const date = new Date(Number(ms) || Date.now());
    const pad = value => String(value).padStart(2,"0");
    return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function gardenRefreshStartTimeControls() {
    const fieldset = el("garden-start-time");
    const earlier = el("garden-start-earlier");
    const wrap = el("garden-start-earlier-wrap");
    const input = el("garden-start-datetime");
    if (!fieldset || !earlier || !wrap || !input) return;

    const own = gardenOwnExperimentForPlot(gardenSelectedPlot);
    fieldset.hidden = Boolean(own);
    if (own) return;

    const nowValue = gardenLocalDateTimeValue(Date.now());
    input.max = nowValue;
    wrap.hidden = !earlier.checked;
    if (earlier.checked && !input.value) input.value = nowValue;
  }

  function gardenStartTimingPayload() {
    const earlier = Boolean(el("garden-start-earlier")?.checked);
    if (!earlier) return {startMode:"now"};

    const input = el("garden-start-datetime");
    const raw = String(input?.value || "").trim();
    if (!raw) throw new Error("Podaj datę i godzinę zasadzenia w grze.");

    const startedAtMs = new Date(raw).getTime();
    if (!Number.isFinite(startedAtMs)) throw new Error("Nieprawidłowa data lub godzina zasadzenia.");
    if (startedAtMs > Date.now()+60000) throw new Error("Czas zasadzenia nie może być w przyszłości.");

    return {
      startMode:"manual",
      startedAtMs:String(Math.round(startedAtMs))
    };
  }

  function gardenLatestResultFor(combo) {
    const wanted = gardenComboKey(combo);
    return (gardenData.results || []).find(item => gardenComboKey(item) === wanted) || null;
  }

  function gardenActiveFor(combo) {
    const wanted = gardenComboKey(combo);
    return (gardenData.active || []).filter(item => gardenComboKey(item) === wanted);
  }

  function gardenOwnExperimentForPlot(plot) {
    const local = gardenLoadLocalPlots()[String(plot)] || null;
    const accountNick = cachedAccountNick();
    const active = gardenData.active || [];

    if (local && local.id) {
      const found = active.find(item => String(item.id) === String(local.id));
      if (found) return {...found,ownerToken:String(local.ownerToken || "")};
    }

    if (accountNick) {
      const found = active.find(item =>
        Number(item.plot) === Number(plot) &&
        normalizedPlayerNick(item.nick) === normalizedPlayerNick(accountNick)
      );
      if (found) return {...found,ownerToken:""};
    }

    return null;
  }


  // ============================================================
  // v21.00 — Ogród: append-only obserwacje etapów i zbiorów
  // ============================================================
  function gardenEventsFor(experimentId) {
    return (gardenData.phases || [])
      .filter(event=>String(event.experimentId)===String(experimentId))
      .slice()
      .sort((a,b)=>(Number(a.observedAt)||0)-(Number(b.observedAt)||0) || String(a.eventId||"").localeCompare(String(b.eventId||"")));
  }

  function gardenPhaseSummary(experiment) {
    if (!experiment || !experiment.id) {
      return {events:[],analysisEvents:[],frames:[],checks:[],lastFrame:null,ready:null};
    }

    // Historia pozostaje append-only. Korekta nie usuwa starego wiersza z OgrodFazy,
    // ale w analizie wykluczamy raport wskazany przez CorrectionOfEventID. Dzięki temu
    // błędne 7 skorygowane później na 6 nie wygląda jak biologiczne cofnięcie 7→6.
    const events=gardenEventsFor(experiment.id);
    const correctedIds=new Set(
      events
        .map(event=>String(event.correctionOfEventId||"").trim())
        .filter(Boolean)
    );
    const analysisEvents=events.filter(
      event=>!correctedIds.has(String(event.eventId||"").trim())
    );

    const frames=analysisEvents.filter(
      event=>event.eventType==="FRAME" && Number.isInteger(Number(event.atlasFrame))
    );
    const checks=analysisEvents.filter(
      event=>event.eventType==="CHECK" &&
        Number.isInteger(Number(event.expectedFrame)) &&
        (event.answer==="YES" || event.answer==="NO")
    );
    const readyEvents=analysisEvents.filter(event=>event.eventType==="READY");
    const ready=readyEvents.length?readyEvents[0]:null;
    const lastFrame=frames.length?frames[frames.length-1]:null;
    let entryLower=Number(experiment.startedAt)||0;
    let entryUpper=lastFrame?Number(lastFrame.observedAt)||0:0;

    if (lastFrame) {
      let firstIndex=frames.length-1;
      while (firstIndex>0 && Number(frames[firstIndex-1].atlasFrame)===Number(lastFrame.atlasFrame)) firstIndex--;
      const firstCurrent=frames[firstIndex];
      entryUpper=Number(firstCurrent.observedAt)||entryUpper;
      const allBefore=analysisEvents.filter(
        event=>(Number(event.observedAt)||0)<entryUpper && event.eventType==="FRAME"
      );
      if (allBefore.length) entryLower=Number(allBefore[allBefore.length-1].observedAt)||entryLower;
    }

    return {events,analysisEvents,frames,checks,lastFrame,ready,entryLower,entryUpper};
  }

  function gardenUsesAutoModel(item) {
    return String(item && item.modelVersion || "").toUpperCase() === GARDEN_AUTO_MODEL_VERSION;
  }

  function gardenDynamicDurationMs(item) {
    const prediction=gardenKernelPrediction({
      plant:item&&item.plant,sun:item&&item.sun,water:item&&item.water,ph:item&&item.ph
    });
    const stored=Math.max(0,Number(item&&item.estimatedReadyAt||0)-Number(item&&item.startedAt||0));
    // Termin zapisany dla aktywnej uprawy może zostać skorygowany przez
    // dobrowolny raport rzeczywistego etapu, dlatego ma pierwszeństwo przed
    // późniejszymi zmianami ogólnego modelu.
    const duration=stored || (prediction&&Number.isFinite(Number(prediction.predictedMs))
      ? Number(prediction.predictedMs)
      : GARDEN_AUTO_MODEL_HOURS*60*60*1000);
    return Math.max(24*60*60*1000,Math.min(96*60*60*1000,Math.round(duration)));
  }

  function gardenReadyReminderDue(item,now=Date.now()) {
    if (!item || item.readyReminderMuted) return false;
    const estimatedReadyAt=Number(item.startedAt||0)+gardenDynamicDurationMs(item);
    if (estimatedReadyAt>now) return false;
    const postponedUntil=Number(item.readyReminderAt||0);
    return !postponedUntil || postponedUntil<=now;
  }

  function gardenCorrectedDurationMs(item,actualFrame,observedAt=Date.now()) {
    const base=gardenDynamicDurationMs(item);
    const frame=Math.max(0,Math.min(9,Math.round(Number(actualFrame)||0)));
    const age=Math.max(60*60*1000,Number(observedAt)-Number(item&&item.startedAt||0));
    // Obraz reprezentuje przedział etapu. Tempo liczymy z jego środka, ale
    // pojedynczy raport tylko częściowo przesuwa prognozę; kolejne ją doprecyzują.
    const implied=age*10/(frame+0.5);
    const expected=gardenUnanchoredAutoFrame(item,observedAt);
    const distance=Math.max(1,Math.abs(frame-expected));
    const evidenceWeight=Math.min(0.65,0.35+distance*0.10);
    const adjusted=base*(1-evidenceWeight)+implied*evidenceWeight;
    return Math.max(24*60*60*1000,Math.min(96*60*60*1000,Math.round(adjusted)));
  }

  function gardenAutoStageMs(item) {
    return gardenDynamicDurationMs(item)/10;
  }

  function gardenUnanchoredAutoFrame(item,now=Date.now()) {
    const age=Math.max(0,Number(now)-Number(item && item.startedAt || 0));
    return Math.max(0,Math.min(9,Math.floor(age/gardenAutoStageMs(item))));
  }

  function gardenAutoProgress(item,now=Date.now()) {
    const stageMs=gardenAutoStageMs(item);
    const summary=gardenPhaseSummary(item);
    const checks=(summary.checks||[])
      .filter(event=>Number(event.observedAt)<=Number(now))
      .slice()
      .sort((a,b)=>Number(a.observedAt)-Number(b.observedAt));
    const anchor=checks.length ? checks[checks.length-1] : null;
    if (!anchor) {
      const age=Math.max(0,Number(now)-Number(item&&item.startedAt||0));
      const progress=age/stageMs;
      return {frame:Math.max(0,Math.min(9,Math.floor(progress))),progress,anchor:null};
    }
    const anchorFrame=anchor.answer==="NO"&&Number.isInteger(Number(anchor.atlasFrame))
      ? Number(anchor.atlasFrame)
      : Number(anchor.expectedFrame);
    // Obserwacja wskazuje przybliżony środek wybranego etapu. Dzięki temu
    // grafika i następne pytania biegną dalej od faktycznie widzianej sadzonki.
    const elapsed=Math.max(0,Number(now)-Number(anchor.observedAt));
    const progress=anchorFrame+0.5+elapsed/stageMs;
    return {frame:Math.max(0,Math.min(9,Math.floor(progress))),progress,anchor};
  }

  function gardenAutoFrame(item,now=Date.now()) {
    return gardenAutoProgress(item,now).frame;
  }

  function gardenAutoStageRemaining(item,now=Date.now()) {
    const state=gardenAutoProgress(item,now);
    if (state.frame>=9) return 0;
    return Math.max(0,(state.frame+1-state.progress)*gardenAutoStageMs(item));
  }

  function gardenDisplayFrame(item,summary,now=Date.now()) {
    if (gardenUsesAutoModel(item)) return gardenAutoFrame(item,now);
    return summary && summary.lastFrame ? Number(summary.lastFrame.atlasFrame) : null;
  }

  function gardenCheckForFrame(summary,frame) {
    const matches=(summary && summary.checks || []).filter(event=>
      (event.answer==="YES"&&Number(event.expectedFrame)===Number(frame)) ||
      (event.answer==="NO"&&Number.isInteger(Number(event.atlasFrame))&&Number(event.atlasFrame)===Number(frame))
    );
    // Jeżeli wcześniejsze „Tak” i późniejsza korekta dotyczą tego samego
    // obrazu, pokazujemy nowszą wiedzę. Błędnie przewidziany etap nie zostaje
    // przy tym oznaczony jako zaliczony — będzie można sprawdzić go ponownie,
    // gdy skorygowana oś czasu rzeczywiście do niego dojdzie.
    return matches.sort((a,b)=>Number(b.observedAt)-Number(a.observedAt))[0] || null;
  }

  function gardenNeedsModelCheck(item,summary,now=Date.now()) {
    if (!item || !gardenUsesAutoModel(item)) return false;
    const frame=gardenAutoFrame(item,now);
    // Etap 1 potwierdza posadzenie. Etap 10 też można sprawdzić wizualnie,
    // lecz zgodność jego obrazu nie oznacza jeszcze gotowości do zbioru.
    return frame>0 && frame<=9 && !gardenCheckForFrame(summary,frame);
  }

  function gardenCheckStats(item,summary) {
    const checks=(summary && summary.checks || []).slice().sort((a,b)=>Number(a.observedAt)-Number(b.observedAt));
    const yes=checks.filter(event=>event.answer==="YES");
    const no=checks.filter(event=>event.answer==="NO");
    const gaps=checks.slice(1).map((event,index)=>Math.max(0,Number(event.observedAt)-Number(checks[index].observedAt)));
    const last=checks.length ? checks[checks.length-1] : null;
    const lastNonReadyYes=yes.filter(event=>Number(event.expectedFrame)<9).slice(-1)[0] || null;
    return {
      checks,yes,no,last,lastNonReadyYes,
      medianGap:gardenMedian(gaps),
      maxGap:gaps.length ? Math.max(...gaps) : 0,
      agreement:checks.length ? yes.length/checks.length : null
    };
  }

  function gardenEvidenceForResult(item) {
    const summary=gardenPhaseSummary(item);
    const stats=gardenCheckStats(item,summary);
    const duration=Math.max(0,Number(item && item.durationMs) || 0);
    const forecastDuration=Math.max(0,Number(item&&item.estimatedReadyAt||0)-Number(item&&item.startedAt||0)) || GARDEN_AUTO_MODEL_HOURS*60*60*1000;
    const lastNotReadyDuration=Number(item&&item.lastNotReadyAt)>Number(item&&item.startedAt)
      ? Number(item.lastNotReadyAt)-Number(item.startedAt)
      : 0;
    const hasNotReadyProof=lastNotReadyDuration>0 && (!Number(item.finishedAt)||Number(item.lastNotReadyAt)<=Number(item.finishedAt));
    const harvestedByForecast=duration>0 && duration<=forecastDuration;
    const provenByDeadline=harvestedByForecast||hasNotReadyProof;
    const modelMismatch=stats.no.length>0;
    const lateWithoutProof=duration>forecastDuration&&!hasNotReadyProof;
    const lateMismatch=lateWithoutProof&&modelMismatch;
    const finalGap=stats.last
      ? Math.max(0,Number(item.finishedAt||0)-Number(stats.last.observedAt||0))
      : 0;
    let confidence="niska";
    if (stats.checks.length>=3 && stats.last && finalGap<=6*60*60*1000) confidence="wysoka";
    else if (stats.checks.length>=1) confidence="średnia";
    return {summary,stats,duration,forecastDuration,lastNotReadyDuration,hasNotReadyProof,harvestedByForecast,lateWithoutProof,provenByDeadline,modelMismatch,lateMismatch,finalGap,confidence};
  }

  function gardenDisplayStage(frame) {
    const number=Number(frame);
    if (!Number.isInteger(number) || number<0 || number>9) return null;
    return number+1;
  }

  function gardenAtlasForPlant(plant) {
    if (plant==="Rzeżucha") return "cress-growth-atlas-20261121.png?v=24.88";
    return /ziemniak/i.test(String(plant||"")) ? "potato-growth-atlas-v4.png?v=21.60" : "onion-growth-atlas.png?v=21.09";
  }

  function gardenFrameSpriteHtml(frame,className="garden-phase-sprite",plant="Cebula") {
    const number=Number(frame);
    if (!Number.isInteger(number) || number<0 || number>9) return "";
    return `<span class="${className}" style="--garden-frame:${number};--garden-atlas:url('${gardenAtlasForPlant(plant)}')" aria-label="Etap ${gardenDisplayStage(number)}"></span>`;
  }

  async function gardenPostAction(action,payload) {
    const nonce=makeRecipeNonce();
    const routes={
      gardenStart:"/garden/start",
      gardenFinish:"/garden/finish",
      gardenResult:"/garden/result",
      gardenCancel:"/garden/cancel",
      gardenPhase:"/garden/phase",
      gardenCheck:"/garden/check",
      gardenSnoozeReady:"/garden/snooze-ready"
    };
    const path=routes[action];
    if (!path) throw new Error("Nieznana operacja Ogrodu.");
    let token="";
    if (playerAccountSessionToken()) token=await cloudflareEnsureSession();
    try {
      return await cloudflareApi(path,{
        method:"POST",
        token,
        body:{...payload,requestId:nonce}
      });
    } catch (err) {
      // Duplikat ustawienia i prośba o potwierdzenie korekty są oczekiwanymi
      // odpowiedziami formularza, nie awarią transportu.
      if (err&&err.payload&&(err.payload.duplicate||err.payload.correctionRequired)) return err.payload;
      throw err;
    }
  }

  function gardenSnoozeLabel(minutes) {
    const value=Number(minutes)||0;
    if (value<60) return `${value} min`;
    return `${value/60} godz.`;
  }

  async function gardenSnoozeReady(own,{minutes=0,muted=false,confirmedNotReady=false}={}) {
    const status=el("garden-action-status");
    if (status) status.textContent=muted?"⏳ Wyciszam przypomnienie…":`⏳ Ustawiam przypomnienie za ${gardenSnoozeLabel(minutes)}…`;
    try {
      const result=await gardenPostAction("gardenSnoozeReady",{
        id:own.id,
        ownerToken:own.ownerToken||"",
        sessionToken:playerAccountSessionToken()||"",
        minutes,
        muted,
        confirmedNotReady
      });
      if (!result||!result.ok) throw new Error(result&&result.error?result.error:"Nie udało się odroczyć przypomnienia.");
      if (result.experiment) {
        gardenData={
          ...gardenData,
          active:(gardenData.active||[]).map(item=>String(item.id)===String(own.id)?{...item,...result.experiment}:item)
        };
      }
      if (experimentalUiAllowed()) {
        const testState=experimentalUiTestState();
        if (testState.gardenReady) {
          testState.gardenReady=false;
          localStorage.setItem(EXPERIMENTAL_UI_TEST_KEY,JSON.stringify(testState));
          experimentalUiSyncTestControls();
        }
      }
      if (status) status.textContent=muted
        ? "✅ Wykrzyknik i powiadomienia wyciszone do końca tej uprawy."
        : `✅ Przypomnę ponownie za ${gardenSnoozeLabel(minutes)}.`;
      gardenRenderPlots();
      gardenRenderEditor();
      experimentalUiRefreshAttention();
      await gardenFetchData({force:true});
      gardenRenderPlots();
      gardenRenderEditor();
      experimentalUiRefreshAttention();
    } catch(err) {
      if (status) status.textContent=`❌ ${err&&err.message?err.message:"Błąd odroczenia przypomnienia."}`;
    }
  }

  const achievementTrackCompleted = new Set();
  const achievementAiWinCompleted = new Set();

  async function achievementTrack(ids) {
    const sessionToken=playerAccountSessionToken();
    const sessionEpoch=playerAccountSessionEpoch;
    if (!sessionToken) return null;
    const unlocked=cachedAccountStatus && cachedAccountStatus.achievements || {};
    const wanted=Array.from(new Set((Array.isArray(ids)?ids:[ids]).map(String).filter(Boolean)))
      .filter(id=>!unlocked[id] && !achievementTrackCompleted.has(`${sessionToken}:${id}`));
    if (!wanted.length) return {ok:true,unlocked};
    wanted.forEach(id=>achievementTrackCompleted.add(`${sessionToken}:${id}`));
    try {
      const result=await cloudflareApi("/achievements/track",{
        method:"POST",
        token:await cloudflareEnsureSession(),
        body:{ids:wanted,requestId:makeRecipeNonce()}
      });
      if (!playerAccountSessionIsCurrent(sessionToken,sessionEpoch)) return null;
      if (result.unlocked) {
        if (cachedAccountStatus) cachedAccountStatus.achievements=result.unlocked;
        cloudflareAchievementCache=result.unlocked;
        cloudflareAchievementCacheAt=Date.now();
        cloudflareAchievementCacheToken=sessionToken;
      }
      return result;
    } catch (err) {
      wanted.forEach(id=>achievementTrackCompleted.delete(`${sessionToken}:${id}`));
      console.warn("[MenelWars Tools] Osiągnięcie nie zostało zapisane:",err);
      return null;
    }
  }

  async function achievementTrackAiWin(presetId,ownLevel,runs,wins) {
    const sessionToken=playerAccountSessionToken();
    const sessionEpoch=playerAccountSessionEpoch;
    if (!sessionToken) return null;
    const levelMatch=String(presetId||"").match(/^preset-(\d+)-/);
    const isUnderdog=Boolean(levelMatch && Number(ownLevel||0)<=Number(levelMatch[1])-5);
    const completionKey=`${sessionToken}:${presetId}:${isUnderdog?"underdog":"regular"}`;
    if (achievementAiWinCompleted.has(completionKey)) return null;
    achievementAiWinCompleted.add(completionKey);
    try {
      const result=await cloudflareApi("/achievements/ai-win",{
        method:"POST",
        token:await cloudflareEnsureSession(),
        body:{presetId,ownLevel,runs,wins,requestId:makeRecipeNonce()}
      });
      if (!playerAccountSessionIsCurrent(sessionToken,sessionEpoch)) return null;
      if (result.unlocked) {
        if (cachedAccountStatus) cachedAccountStatus.achievements=result.unlocked;
        cloudflareAchievementCache=result.unlocked;
        cloudflareAchievementCacheAt=Date.now();
        cloudflareAchievementCacheToken=sessionToken;
      }
      return result;
    } catch (err) {
      achievementAiWinCompleted.delete(completionKey);
      console.warn("[MenelWars Tools] Wygrana z AI nie została zapisana:",err);
      return null;
    }
  }

  async function gardenRecordModelCheck(frame,answer,actualFrame=null) {
    const own=gardenOwnExperimentForPlot(gardenSelectedPlot);
    if (!own || !gardenUsesAutoModel(own)) return;
    const summary=gardenPhaseSummary(own);
    if (gardenCheckForFrame(summary,frame)) return;
    const status=el("garden-action-status");
    const observedAt=Date.now();
    const pendingEventId=`local-check-${observedAt}-${Math.random().toString(36).slice(2)}`;
    gardenPendingPhase={
      experimentId:String(own.id),eventId:pendingEventId,eventType:"CHECK",
      expectedFrame:Number(frame),answer:String(answer),
      atlasFrame:actualFrame!==null&&Number.isInteger(Number(actualFrame))?Number(actualFrame):null,
      observedAt,source:"AUTO_CHECK"
    };
    gardenData={...gardenData,phases:[...(gardenData.phases||[]),gardenPendingPhase]};
    gardenRenderPlots();
    gardenRenderEditor();
    criticalOperationStart("🌿 Zapisuję odpowiedź…","Odpowiedź znika z ekranu, a potwierdzenie serwera trwa w tle.");
    let overlayReleased=false;
    const releaseOverlay=()=>{
      if (overlayReleased) return;
      overlayReleased=true;
      criticalOperationFinish();
    };
    const releaseTimer=setTimeout(()=>{
      if (status) status.textContent="⌛ Odpowiedź zapisuje się w tle — możesz dalej korzystać z Ogrodu.";
      releaseOverlay();
    },700);
    try {
      const correctedDuration=answer==="NO" && actualFrame!==null && Number.isInteger(Number(actualFrame))
        ? gardenCorrectedDurationMs(own,Number(actualFrame),observedAt)
        : gardenDynamicDurationMs(own);
      const result=await gardenPostAction("gardenCheck",{
        id:own.id,ownerToken:own.ownerToken||"",sessionToken:playerAccountSessionToken()||"",
        expectedFrame:Number(frame),answer:String(answer),
        actualFrame:actualFrame!==null&&Number.isInteger(Number(actualFrame))?Number(actualFrame):null,
        estimatedDurationMs:correctedDuration
      });
      if (!result || !result.ok) throw new Error(result&&result.error?result.error:"Nie udało się zapisać odpowiedzi.");
      gardenPendingPhase=null;
      if (status) status.textContent=answer==="YES"
        ? "✅ Zapisano zgodność etapu."
        : `✅ Zapisano rzeczywisty etap ${gardenDisplayStage(actualFrame)} i przeliczono termin.`;
      await gardenFetchData({force:true});
      const updatedOwn=gardenOwnExperimentForPlot(gardenSelectedPlot);
      const checkCount=updatedOwn ? gardenCheckStats(updatedOwn,gardenPhaseSummary(updatedOwn)).checks.length : 0;
      achievementTrack(["garden_check",checkCount>=3?"garden_checks_three":""].filter(Boolean));
    } catch(err) {
      if (gardenPendingPhase && gardenPendingPhase.eventId===pendingEventId) {
        gardenPendingPhase=null;
        gardenData={...gardenData,phases:(gardenData.phases||[]).filter(event=>String(event.eventId||"")!==pendingEventId)};
        gardenRenderPlots();
        gardenRenderEditor();
      }
      if (status) status.textContent=`❌ ${err&&err.message?err.message:"Błąd zapisu odpowiedzi."}`;
    } finally {
      clearTimeout(releaseTimer);
      releaseOverlay();
    }
  }

  async function gardenRecordPhase(atlasFrame,correction=false) {
    const own=gardenOwnExperimentForPlot(gardenSelectedPlot);
    if (!own) return;
    const status=el("garden-action-status");
    const observedAt=Date.now();
    const pendingEventId=`local-phase-${observedAt}-${Math.random().toString(36).slice(2)}`;
    gardenPendingPhase={experimentId:String(own.id),eventId:pendingEventId,eventType:"FRAME",atlasFrame:Number(atlasFrame),observedAt};
    gardenData={...gardenData,phases:[...(gardenData.phases||[]),gardenPendingPhase]};
    gardenRenderPlots();
    gardenRenderEditor();
    criticalOperationStart("🌿 Zapisuję etap…","Dopisuję obserwację do historii faz. Poprzednie raporty nie są nadpisywane.");
    // Zapis fazy nie zmienia samej uprawy — jest tylko obserwacją pomocniczą.
    // Po krótkim potwierdzeniu wysyłki zwalniamy interfejs, a bezpieczne
    // oczekiwanie na ten sam nonce trwa dalej w tle tej funkcji.
    let overlayReleased=false;
    const releaseOverlay=()=>{
      if (overlayReleased) return;
      overlayReleased=true;
      criticalOperationFinish();
    };
    const releaseTimer=setTimeout(()=>{
      if (status) status.textContent="⌛ Zapis etapu trwa w tle — możesz dalej korzystać z Ogrodu.";
      releaseOverlay();
    },700);
    try {
      let result=await gardenPostAction("gardenPhase",{
        id:own.id,ownerToken:own.ownerToken||"",sessionToken:playerAccountSessionToken()||"",
        eventType:"FRAME",atlasFrame:Number(atlasFrame),correction:correction?"1":"0",observedAtMs:observedAt
      });
      if (result && result.correctionRequired && !correction) {
        criticalOperationFinish();
        const accepted=window.confirm(`${result.error||"Wybrano wcześniejszy etap."}\n\nZapisać to jako korektę poprzedniego raportu? Historia pozostanie zachowana.`);
        if (!accepted) return;
        criticalOperationStart("🌿 Zapisuję korektę…","Dopisuję oznaczoną korektę do append-only historii faz.");
        result=await gardenPostAction("gardenPhase",{
          id:own.id,ownerToken:own.ownerToken||"",sessionToken:playerAccountSessionToken()||"",
          eventType:"FRAME",atlasFrame:Number(atlasFrame),correction:"1",observedAtMs:observedAt
        });
      }
      if (!result || !result.ok) throw new Error(result&&result.error?result.error:"Nie udało się zapisać etapu.");
      gardenPendingPhase=null;
      if (status) status.textContent=result.correction?`✅ Zapisano korektę: etap ${gardenDisplayStage(atlasFrame)}.`:`✅ Zapisano obserwację: etap ${gardenDisplayStage(atlasFrame)}.`;
      await gardenFetchData({force:true});
    } catch(err) {
      if (gardenPendingPhase && gardenPendingPhase.eventId===pendingEventId) {
        gardenPendingPhase=null;
        gardenData={...gardenData,phases:(gardenData.phases||[]).filter(event=>String(event.eventId||"")!==pendingEventId)};
        gardenRenderPlots();
        gardenRenderEditor();
      }
      if (status) status.textContent=`❌ ${err&&err.message?err.message:"Błąd zapisu etapu."}`;
    } finally {
      clearTimeout(releaseTimer);
      releaseOverlay();
    }
  }

  async function gardenRecordReady() {
    const own=gardenOwnExperimentForPlot(gardenSelectedPlot);
    if (!own) return;
    const status=el("garden-action-status");
    if (!window.confirm("Potwierdzić timestamp: gra pokazuje „Gotowe do zbioru”? READY jest zapisywane niezależnie od klatki 9 i od późniejszego zbioru.")) return;
    const observedAt=Date.now();
    const pendingEventId=`local-ready-${observedAt}-${Math.random().toString(36).slice(2)}`;
    gardenPendingPhase={experimentId:String(own.id),eventId:pendingEventId,eventType:"READY",observedAt};
    gardenData={...gardenData,phases:[...(gardenData.phases||[]),gardenPendingPhase]};
    gardenRenderPlots();
    gardenRenderEditor();
    criticalOperationStart("✅ Zapisuję READY…","Zapisuję moment, w którym gra pokazała gotowość do zbioru.");
    let overlayReleased=false;
    const releaseOverlay=()=>{
      if (overlayReleased) return;
      overlayReleased=true;
      criticalOperationFinish();
    };
    const releaseTimer=setTimeout(()=>{
      if (status) status.textContent="⌛ READY zapisuje się w tle — możesz dalej korzystać z Ogrodu.";
      releaseOverlay();
    },700);
    try {
      const result=await gardenPostAction("gardenPhase",{
        id:own.id,ownerToken:own.ownerToken||"",sessionToken:playerAccountSessionToken()||"",
        eventType:"READY",observedAtMs:observedAt
      });
      if (!result || !result.ok) throw new Error(result&&result.error?result.error:"Nie udało się zapisać READY.");
      gardenPendingPhase=null;
      if (status) status.textContent="✅ Zapisano READY. Zbiór możesz zakończyć osobnym przyciskiem, gdy faktycznie zbierzesz roślinę.";
      await gardenFetchData({force:true});
    } catch(err) {
      if (gardenPendingPhase && gardenPendingPhase.eventId===pendingEventId) {
        gardenPendingPhase=null;
        gardenData={...gardenData,phases:(gardenData.phases||[]).filter(event=>String(event.eventId||"")!==pendingEventId)};
        gardenRenderPlots();
        gardenRenderEditor();
      }
      if (status) status.textContent=`❌ ${err&&err.message?err.message:"Błąd zapisu READY."}`;
    } finally {
      clearTimeout(releaseTimer);
      releaseOverlay();
    }
  }

  function gardenRenderPhaseTools(own) {
    const tools=el("garden-phase-tools");
    if (!tools) return;
    tools.hidden=!own;
    if (!own) return;
    const summary=gardenPhaseSummary(own);
    if (!gardenUsesAutoModel(own)) {
      tools.innerHTML=`<strong>🌿 Starszy pomiar</strong><div class="muted">Historia ręcznie zgłoszonych etapów pozostaje zachowana. Nowe odpowiedzi Tak/Nie działają dla nowych upraw automatycznych.</div>`;
      return;
    }
    const frame=gardenAutoFrame(own);
    const stage=gardenDisplayStage(frame);
    // Etap 1 jest potwierdzony samym udanym posadzeniem; pierwsza
    // sensowna obserwacja porównawcza zaczyna się od etapu 2.
    const canAskForCheck=frame>0 && frame<=9;
    const check=canAskForCheck ? gardenCheckForFrame(summary,frame) : null;
    const sprite=gardenFrameSpriteHtml(frame,"garden-phase-sprite",own.plant)+(own.plant==="Rzeżucha"?`<div class="muted">Czas wzrostu Rzeżuchy jest szacunkiem eksperymentalnym; bez pomiarów przyjmujemy domyślnie 52 godziny. Potwierdzaj etapy według gry, aby poprawiać model.</div>`:"");
    const stats=gardenCheckStats(own,summary);
    const estimatedReadyAt=Number(own.startedAt||0)+gardenDynamicDurationMs(own);
    const modelRemaining=Math.max(0,estimatedReadyAt-Date.now());
    const stageRemaining=gardenAutoStageRemaining(own);
    const reminderAt=Number(own.readyReminderAt||0);
    const lastNotReadyAt=Number(own.lastNotReadyAt||0);
    const reminderMuted=Boolean(own.readyReminderMuted);
    const reminderConfirmsGrowth=Boolean(own.readyReminderIsNotReady);
    const reminderDue=gardenReadyReminderDue(own);
    const timingText=frame===9
      ? modelRemaining>0
        ? `Przewidywany zbiór za ${gardenFormatDuration(modelRemaining)} (${gardenFormatDeadline(estimatedReadyAt)}).`
        : reminderMuted
          ? reminderConfirmsGrowth
            ? "Sprawdzono: roślina nadal rosła · przypomnienie wyłączone dla tej uprawy."
            : "Przypomnienie wyłączone dla tej uprawy."
          : reminderAt>Date.now()
            ? `${reminderConfirmsGrowth?"Sprawdzono: roślina nadal rosła · ":""}Przypomnienie ${new Date(reminderAt).toLocaleString("pl-PL",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}.`
            : "Szacowany czas wzrostu już minął · sprawdź w grze, czy można zebrać plon."
      : `Kolejny etap za ${gardenFormatDuration(stageRemaining)} · przewidywany zbiór za ${gardenFormatDuration(modelRemaining)} (${gardenFormatDeadline(estimatedReadyAt)}).`;
    const correctionPicker=canAskForCheck&&!check
      ? `<div class="garden-check-correction" data-garden-correction hidden>
          <div class="garden-check-direction" data-garden-direction-step>
            <b>Jak wygląda roślina?</b>
            <div class="garden-phase-answer-actions">
              <button type="button" class="secondary-btn" data-garden-direction="earlier">🌱 Jest mniej rozwinięta</button>
              ${frame<9?`<button type="button" class="secondary-btn" data-garden-direction="later">🌿 Jest bardziej rozwinięta</button>`:""}
            </div>
          </div>
          <div class="garden-check-images" data-garden-images hidden></div>
        </div>`
      : "";
    const stageTenHint=frame===9
      ? `<div class="garden-phase-note">Etap 10 może trwać przed zbiorem. Odpowiedź „Tak” potwierdza tylko wygląd, nie gotowość rośliny.</div>`
      : "";
    const report=frame===0
      ? `<div class="garden-phase-note">🌱 Etap 1 został potwierdzony przez posadzenie. Pierwsze pytanie pojawi się przy etapie 2.</div>`
      : check
        ? `<div class="garden-phase-note">${check.answer==="YES"
          ? "✅ Zapisano: etap się zgadza."
          : `↔️ Zapisano rzeczywisty etap ${gardenDisplayStage(check.atlasFrame)} — od niego biegnie dalsza prognoza.`} Jedna odpowiedź na etap wystarczy.</div>`
        : `<div class="garden-phase-question"><b>Czy w grze widzisz teraz etap ${stage}?</b><div class="garden-phase-answer-actions"><button type="button" class="primary-btn" data-garden-check="YES">✅ Tak</button><button type="button" class="secondary-btn" data-garden-check="NO">❌ Nie</button></div>${correctionPicker}</div>`;
    const readyCheck=frame===9&&modelRemaining===0&&reminderDue&&Boolean(check)
      ? `<div class="garden-phase-question"><b>🌱 Co wiesz o roślinie?</b><div class="muted">Tylko potwierdzone sprawdzenie w grze może wydłużyć model wzrostu.</div><div class="garden-phase-answer-actions"><button type="button" class="secondary-btn" data-garden-reminder-mode="checked">Sprawdzono — nadal rośnie</button><button type="button" class="secondary-btn" data-garden-reminder-mode="later">Nie sprawdzam teraz</button></div><div class="garden-check-correction" data-garden-snooze-options hidden><b data-garden-snooze-title>Kiedy przypomnieć ponownie?</b><div class="garden-phase-answer-actions"><button type="button" class="secondary-btn" data-garden-snooze="30">Za 30 min</button><button type="button" class="secondary-btn" data-garden-snooze="60">Za 1 godz.</button><button type="button" class="secondary-btn" data-garden-snooze="180">Za 3 godz.</button><button type="button" class="secondary-btn" data-garden-snooze="360">Za 6 godz.</button><button type="button" class="secondary-btn" data-garden-snooze="720">Za 12 godz.</button><button type="button" class="secondary-btn" data-garden-snooze="1440">Za 24 godz.</button><button type="button" class="secondary-btn" data-garden-snooze="mute">Wycisz do zbioru</button></div></div></div>`
      : lastNotReadyAt&&frame===9
        ? `<div class="garden-phase-note">✅ Ostatnio potwierdzono dalszy wzrost: ${new Date(lastNotReadyAt).toLocaleString("pl-PL",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}.</div>`
        : "";
    tools.innerHTML=`<div class="garden-phase-head"><div><strong>🌿 Automatyczny etap ${stage}/10</strong><div class="muted">${escapeHtml(timingText)}</div></div><span class="chip">${stats.checks.length} raportów</span></div><div class="garden-auto-phase-visual">${sprite}</div>${stageTenHint}${report}${readyCheck}<div class="muted garden-phase-note">Brak odpowiedzi nie obniża wyniku i nie powoduje dodatkowych powiadomień. Raport rzeczywistego etapu koryguje prognozę zbioru.</div>`;
    let reminderMode="";
    tools.querySelectorAll("[data-garden-reminder-mode]").forEach(button=>button.addEventListener("click",()=>{
      reminderMode=button.dataset.gardenReminderMode||"later";
      const options=tools.querySelector("[data-garden-snooze-options]");
      if (options) options.hidden=false;
    }));
    tools.querySelectorAll("[data-garden-snooze]").forEach(button=>button.addEventListener("click",()=>{
      const value=button.dataset.gardenSnooze;
      const confirmedNotReady=reminderMode==="checked";
      gardenSnoozeReady(own,value==="mute"?{muted:true,confirmedNotReady}:{minutes:Number(value),confirmedNotReady});
    }));
    tools.querySelector('[data-garden-check="YES"]')?.addEventListener("click",()=>{
      gardenRecordModelCheck(frame,"YES");
    });
    tools.querySelector('[data-garden-check="NO"]')?.addEventListener("click",()=>{
      const correction=tools.querySelector("[data-garden-correction]");
      if (correction) correction.hidden=false;
    });
    tools.querySelectorAll("[data-garden-direction]").forEach(button=>button.addEventListener("click",()=>{
      const earlier=button.dataset.gardenDirection==="earlier";
      const candidates=[];
      for (let distance=1;distance<=9;distance++) {
        const candidate=frame+(earlier?-distance:distance);
        if (candidate>=0&&candidate<=9) candidates.push(candidate);
      }
      const images=tools.querySelector("[data-garden-images]");
      const direction=tools.querySelector("[data-garden-direction-step]");
      if (!images) return;
      if (direction) direction.hidden=true;
      images.hidden=false;
      const renderCandidatePage=(page=0)=>{
        const pageSize=2;
        const pageCount=Math.max(1,Math.ceil(candidates.length/pageSize));
        const safePage=Math.max(0,Math.min(pageCount-1,page));
        const visible=candidates.slice(safePage*pageSize,safePage*pageSize+pageSize);
        const fartherLabel=earlier?"🌱 Pokaż jeszcze wcześniejsze":"🌿 Pokaż jeszcze późniejsze";
        const nearerLabel=earlier?"🌿 Pokaż późniejsze":"🌱 Pokaż wcześniejsze";
        images.innerHTML=`<b>Wybierz najbardziej podobny obraz:</b>
          <div class="garden-check-image-grid">${visible.map(candidate=>`<button type="button" class="garden-phase-option" data-garden-actual-frame="${candidate}" aria-label="Etap ${gardenDisplayStage(candidate)}">${gardenFrameSpriteHtml(candidate,"garden-phase-sprite",own.plant)}<b>${gardenDisplayStage(candidate)}</b></button>`).join("")}</div>
          <div class="garden-phase-answer-actions garden-check-page-actions">
            ${safePage>0?`<button type="button" class="secondary-btn" data-garden-page="${safePage-1}">${nearerLabel}</button>`:""}
            ${safePage<pageCount-1?`<button type="button" class="secondary-btn" data-garden-page="${safePage+1}">${fartherLabel}</button>`:""}
          </div>
          <button type="button" class="secondary-btn garden-check-direction-back" data-garden-direction-back>← Zmień kierunek</button>`;
        images.querySelectorAll("[data-garden-actual-frame]").forEach(option=>option.addEventListener("click",()=>{
          gardenRecordModelCheck(frame,"NO",Number(option.dataset.gardenActualFrame));
        }));
        images.querySelectorAll("[data-garden-page]").forEach(pageButton=>pageButton.addEventListener("click",()=>{
          renderCandidatePage(Number(pageButton.dataset.gardenPage));
        }));
        images.querySelector("[data-garden-direction-back]")?.addEventListener("click",()=>{
          images.hidden=true;
          if (direction) direction.hidden=false;
        });
      };
      renderCandidatePage();
    }));
  }

  function gardenObservedDuration(item) {
    const summary=gardenPhaseSummary(item);
    if (summary.ready && Number(summary.ready.observedAt)>Number(item.startedAt)) {
      return {duration:Number(summary.ready.observedAt)-Number(item.startedAt),source:"READY"};
    }
    if (Number(item.durationMs)>0) return {duration:Number(item.durationMs),source:"HARVEST"};
    return null;
  }

  function gardenStageObservation(item,evidence) {
    const startedAt=Number(item&&item.startedAt)||0;
    if (!startedAt) return null;
    const rows=(evidence?.stats?.checks||[]).map(event=>{
      const frame=event.answer==="NO"&&Number.isInteger(Number(event.atlasFrame))
        ? Number(event.atlasFrame)
        : Number(event.expectedFrame);
      const age=Number(event.observedAt)-startedAt;
      if (!Number.isInteger(frame)||frame<0||frame>8||age<=0) return null;
      const duration=Math.max(24*60*60*1000,Math.min(96*60*60*1000,age*10/(frame+0.5)));
      // Późniejsze obrazy zawężają czas mocniej. Wybrany przy odpowiedzi „Nie”
      // rzeczywisty obraz jest nieco silniejszym dowodem niż zwykłe „Tak”.
      const weight=(0.08+0.22*(frame/8))*(event.answer==="NO"&&Number.isInteger(Number(event.atlasFrame))?1:0.72);
      return {duration,weight};
    }).filter(Boolean);
    if (!rows.length) return null;
    const total=rows.reduce((sum,row)=>sum+row.weight,0);
    return {
      duration:rows.reduce((sum,row)=>sum+row.duration*row.weight,0)/total,
      weight:Math.min(0.48,total),
      source:"STAGES"
    };
  }

  function gardenObservationForModel(item) {
    if(item?.modelVersion==="GAME_TIME" && Number(item.durationMs)>0) return {duration:Number(item.durationMs),source:"GAME_TIME",weight:1};
    if (gardenUsesAutoModel(item)) {
      const evidence=gardenEvidenceForResult(item);
      if (!evidence.duration) return null;
      const reportWeight=Math.min(0.28,evidence.stats.checks.length*0.08);
      const agreementWeight=evidence.stats.agreement==null
        ? 0
        : Math.max(-0.16,Math.min(0.16,(evidence.stats.agreement-0.5)*0.32));
      const stage=gardenStageObservation(item,evidence);
      let harvest=null;

      if (evidence.hasNotReadyProof) {
        // Wiemy jedynie, że dojrzenie nastąpiło po ostatnim sprawdzeniu i nie
        // później niż zbiór. Środek przedziału jest neutralnym oszacowaniem,
        // a szeroki przedział automatycznie obniża wagę wyniku.
        const lower=Math.min(evidence.lastNotReadyDuration,evidence.duration);
        const gap=Math.max(0,evidence.duration-lower);
        harvest={
          duration:lower+gap/2,
          source:"NOT_READY_TO_HARVEST",
          weight:Math.max(0.18,Math.min(0.82,0.72/(1+gap/(6*60*60*1000))+reportWeight+agreementWeight))
        };
      } else if (evidence.harvestedByForecast) {
        // Zbiór przed prognozą dowodzi, że roślina była gotowa najpóźniej w
        // tej chwili. Może bezpiecznie skracać model, lecz ma mniejszą wagę
        // niż przedział oparty na świadomym sprawdzeniu.
        harvest={
          duration:evidence.duration,
          source:"EARLY_HARVEST",
          weight:Math.max(0.25,Math.min(0.78,0.5+reportWeight+agreementWeight))
        };
      }

      // Późny odbiór bez „Sprawdzono — nadal rośnie” nie może wydłużać
      // prognozy. Odpowiedzi etapów pozostają jednak niezależnym dowodem.
      if (!harvest) return stage ? {...stage,evidence} : null;
      if (!stage) return {...harvest,evidence};
      const combinedWeight=harvest.weight+stage.weight;
      return {
        duration:(harvest.duration*harvest.weight+stage.duration*stage.weight)/combinedWeight,
        source:`${harvest.source}_AND_STAGES`,
        weight:Math.min(1,combinedWeight),
        evidence
      };
    }

    const observed=gardenObservedDuration(item);
    if (!observed || !Number.isFinite(observed.duration) || observed.duration<=0) return null;

    // Starsze pomiary ręczne zachowują wcześniejsze zasady, aby nie usuwać
    // historycznych danych z okresu przed automatycznym modelem.
    // Obie wartości nadal są górnym ograniczeniem rzeczywistego momentu
    // dojrzenia, a nie „prawdą co do sekundy”.
    const startWeight=String(item.startSource||"LIVE").toUpperCase()==="MANUAL" ? 0.65 : 1;
    const endWeight=observed.source==="READY" ? 1 : 0.78;
    return {
      duration:observed.duration,
      source:observed.source,
      weight:startWeight*endWeight
    };
  }

  function gardenBestCompletedCenter(plant) {
    const rows=(gardenData.results||[])
      .filter(item=>item.plant===plant)
      .map(item=>({item,obs:gardenObservationForModel(item)}))
      .filter(x=>x.obs&&x.obs.duration>0);

    rows.sort((a,b)=>
      a.obs.duration/Math.max(0.1,a.obs.weight) -
      b.obs.duration/Math.max(0.1,b.obs.weight)
    );
    return rows[0]||null;
  }

  function gardenFastestKnown(plant) {
    const rows=(gardenData.results||[])
      .filter(item=>item.plant===plant)
      .map(item=>({item,obs:gardenObservationForModel(item)}))
      .filter(row=>row.obs&&Number(row.obs.duration)>0);
    rows.sort((left,right)=>Number(left.obs.duration)-Number(right.obs.duration)||Number(right.obs.weight)-Number(left.obs.weight));
    return rows[0]||null;
  }

  function gardenRaceCenter(plant) {
    const grouped=new Map();
    (gardenData.active||[])
      .filter(item=>item.plant===plant)
      .forEach(item=>{
        const summary=gardenPhaseSummary(item);
        if (!summary.lastFrame || !summary.entryUpper) return;
        const frame=Number(summary.lastFrame.atlasFrame);
        if (!Number.isInteger(frame)) return;
        if (!grouped.has(frame)) grouped.set(frame,[]);
        grouped.get(frame).push({
          item,
          summary,
          upper:Math.max(0,Number(summary.entryUpper)-Number(item.startedAt||0)),
          weight:String(item.startSource||"LIVE").toUpperCase()==="MANUAL"?0.65:1
        });
      });

    // Do wyznaczania centrum używamy tylko grup, w których naprawdę można
    // porównać co najmniej dwie rośliny na TYM SAMYM frame. Nie porównujemy
    // frame 7 z frame 6 i nie zamieniamy numeru klatki na procent.
    const comparable=[...grouped.entries()]
      .filter(([,rows])=>rows.length>=2)
      .sort((a,b)=>b[1].length-a[1].length || b[0]-a[0]);
    if (!comparable.length) return null;

    const [frame,rows]=comparable[0];
    rows.sort((a,b)=>
      a.upper/Math.max(0.1,a.weight) -
      b.upper/Math.max(0.1,b.weight)
    );
    return {item:rows[0].item,frame,count:rows.length,source:"FRAME"};
  }

  function gardenCandidateIsActive(candidate) {
    const wanted=gardenComboKey(candidate);
    return (gardenData.active||[]).some(item=>gardenComboKey(item)===wanted);
  }

  function gardenHalton(index,base) {
    let f=1,result=0,i=Math.max(1,index);
    while(i>0){f/=base;result+=f*(i%base);i=Math.floor(i/base);} return result;
  }

  function gardenResearchDistance(a,b) {
    if (!a || !b) return Infinity;
    const ds=(Number(a.sun)-Number(b.sun))/25;
    const dw=(Number(a.water)-Number(b.water))/25;
    const dp=(Number(a.ph)-Number(b.ph))/2;
    return Math.sqrt(ds*ds+dw*dw+dp*dp);
  }

  function gardenNearestResearchDistance(candidate) {
    const rows=[]
      .concat(gardenData.active||[])
      .concat(gardenData.results||[])
      .filter(item=>item&&item.plant===candidate.plant);
    if (!rows.length) return Infinity;
    return Math.min(...rows.map(item=>gardenResearchDistance(candidate,item)));
  }

  function gardenScheduleEditorRender() {
    if (gardenControlRenderTimer) clearTimeout(gardenControlRenderTimer);
    gardenControlRenderTimer=setTimeout(()=>{
      gardenControlRenderTimer=null;
      gardenRenderEditor();
    },140);
  }

  function gardenFlushEditorRender() {
    if (gardenControlRenderTimer) {
      clearTimeout(gardenControlRenderTimer);
      gardenControlRenderTimer=null;
    }
    gardenRenderEditor();
  }

  // Późny zbiór sam w sobie nie dowodzi wolnego wzrostu, ale odpowiedź
  // „Nie” dowodzi, że automatyczny przebieg 52 h nie pasował do rośliny.
  // Nie wymyślamy z tego sztucznego czasu — używamy tylko łagodnej kary,
  // aby model nie proponował w kółko tego samego niedopasowanego obszaru.
  function gardenModelMismatchPenalty(candidate) {
    const rows=(gardenData.results||[])
      .filter(item=>item&&item.plant===candidate.plant)
      .map(item=>({item,evidence:gardenEvidenceForResult(item)}))
      .filter(row=>row.evidence.lateMismatch);
    if (!rows.length) return 0;

    let weighted=0;
    let totalWeight=0;
    rows.forEach(row=>{
      const distance=gardenResearchDistance(candidate,row.item);
      const proximity=Math.exp(-0.5*Math.pow(distance/0.75,2));
      const checks=Math.max(1,row.evidence.stats.checks.length);
      const mismatchShare=row.evidence.stats.no.length/checks;
      const evidenceWeight=Math.min(1,0.35+row.evidence.stats.no.length*0.2);
      weighted+=proximity*mismatchShare*evidenceWeight;
      totalWeight+=proximity;
    });
    return totalWeight>0 ? Math.max(0,Math.min(1,weighted/totalWeight)) : 0;
  }

  function gardenKernelPrediction(candidate) {
    return window.GardenGrowth.predict(gardenData,candidate);
  }
  function gardenCandidatePool(mode,center,plant,n) {
    const pool=[];
    const push=(sun,water,ph)=>{
      const candidate={
        plant,
        sun:gardenClampValue(sun,0,100,1,60),
        water:gardenClampValue(water,0,100,1,50),
        ph:gardenClampValue(ph,0,14,0.1,7)
      };
      const keyValue=gardenComboKey(candidate);
      if (!pool.some(item=>gardenComboKey(item)===keyValue)) pool.push(candidate);
    };

    if (mode==="Zawężanie") {
      const offsets=[
        [4,0,0],[-4,0,0],[0,4,0],[0,-4,0],[0,0,0.2],[0,0,-0.2],
        [8,0,0],[-8,0,0],[0,8,0],[0,-8,0],[0,0,0.4],[0,0,-0.4],
        [6,-5,0.2],[-6,5,-0.2],[5,5,-0.3],[-5,-5,0.3],
        [10,-8,0],[-10,8,0],[8,0,0.4],[-8,0,-0.4]
      ];
      offsets.forEach(offset=>push(
        Number(center.sun)+offset[0],
        Number(center.water)+offset[1],
        Number(center.ph)+offset[2]
      ));
    } else {
      for (let k=0;k<64;k++) {
        const i=n+1+k;
        push(
          Math.round(gardenHalton(i,2)*100),
          Math.round(gardenHalton(i,3)*100),
          Number((gardenHalton(i,5)*14).toFixed(1))
        );
      }
    }
    return pool;
  }

  function gardenChooseModelCandidate(pool) {
    const candidates=pool
      .filter(candidate=>!gardenCandidateIsActive(candidate))
      .map(candidate=>({
        candidate,
        prediction:gardenKernelPrediction(candidate),
        novelty:gardenNearestResearchDistance(candidate),
        mismatchPenalty:gardenModelMismatchPenalty(candidate)
      }));
    if (!candidates.length) return null;

    const predicted=candidates.filter(item=>item.prediction);
    if (!predicted.length) {
      return candidates.sort((a,b)=>(b.novelty-0.5*b.mismatchPenalty)-(a.novelty-0.5*a.mismatchPenalty))[0];
    }

    const times=predicted.map(item=>item.prediction.predictedMs);
    const uncertainties=predicted.map(item=>item.prediction.uncertaintyMs);
    const minTime=Math.min(...times),maxTime=Math.max(...times);
    const minUnc=Math.min(...uncertainties),maxUnc=Math.max(...uncertainties);

    predicted.forEach(item=>{
      const quality=maxTime>minTime
        ? (maxTime-item.prediction.predictedMs)/(maxTime-minTime)
        : 0.5;
      const uncertainty=maxUnc>minUnc
        ? (item.prediction.uncertaintyMs-minUnc)/(maxUnc-minUnc)
        : 0.5;
      const novelty=Math.min(1,item.novelty/1.4);
      const nearDuplicatePenalty=item.novelty<0.22 ? 0.55 : item.novelty<0.38 ? 0.20 : 0;
      item.score=0.52*quality+0.30*uncertainty+0.18*novelty-nearDuplicatePenalty-0.28*item.mismatchPenalty;
    });
    predicted.sort((a,b)=>b.score-a.score || b.novelty-a.novelty);
    return predicted[0];
  }

  function gardenExperimentalRecommendation(combo) {
    const plant=combo.plant||"Cebula";
    const completed=(gardenData.results||[]).filter(x=>x.plant===plant);
    const active=(gardenData.active||[]).filter(x=>x.plant===plant);
    const n=completed.length+active.length;
    const best=gardenBestCompletedCenter(plant);
    const race=gardenRaceCenter(plant);
    const center=best
      ? best.item
      : race
        ? race.item
        : {plant,sun:60,water:50,ph:7};

    // 1/7 ≈ 14.3% daje kontrolowaną replikację w środku uzgodnionego pasma
    // 10–20%. Pozostałe rekomendacje przeplatają eksplorację i zawężanie.
    const mode=n>0 && n%7===0
      ? "Kontrola / replikacja"
      : (completed.length>=3 && n%2===0 ? "Zawężanie" : "Eksploracja");

    if (mode==="Kontrola / replikacja") {
      const candidate={plant,sun:Number(center.sun),water:Number(center.water),ph:Number(center.ph)};
      const prediction=gardenKernelPrediction(candidate);
      const reason=best
        ? "Celowo powtarzamy obecnie najlepszy wariant z obserwacji etapów i zbiorów, żeby sprawdzić powtarzalność."
        : race
          ? `Celowo replikujemy lidera porównania na tym samym etapie ${race.frame}; frame nie jest procentem postępu.`
          : "Powtarzamy punkt kontrolny 60/50/7; to punkt startowy, nie uznane optimum.";
      return {mode,candidate,reason,best,race,count:n,prediction,replication:true};
    }

    const pool=gardenCandidatePool(mode,center,plant,n);
    const chosen=gardenChooseModelCandidate(pool) || {candidate:pool[0]||{plant,sun:60,water:50,ph:7},prediction:null,novelty:Infinity};
    let reason="";
    if (mode==="Zawężanie") {
      reason=chosen.prediction
        ? "Badamy sąsiedztwo aktualnego lidera, równoważąc przewidywany czas, niepewność modelu i karę za prawie-duplikaty."
        : "Badamy bliskie sąsiedztwo aktualnego lidera małym krokiem; danych jest jeszcze za mało na stabilną predykcję 3D.";
    } else {
      reason=chosen.prediction
        ? "Wybieramy informacyjny punkt 3D: model łączy obiecujący obszar z wysoką niepewnością i odległością od trwających prób."
        : "Wybieramy szeroko odległy punkt Haltona, żeby zdobyć nową informację zamiast kopiować bieżące próby.";
    }
    return {mode,candidate:chosen.candidate,reason,best,race,count:n,prediction:chosen.prediction||null,replication:false};
  }

  function gardenRenderRecommendation(own) {
    const host=el("garden-recommendation");
    if (!host) return;
    if (own) {host.hidden=true;host.innerHTML="";return;}
    const rec=gardenExperimentalRecommendation(gardenCurrentControls());
    const c=rec.candidate;
    const fastest=gardenFastestKnown(c.plant);
    host.hidden=false;
    const prediction=rec.prediction;
    const modelLine=prediction
      ? `<div class="garden-model-prediction">🧪 Lokalny model: przewidywany górny czas ~<b>${escapeHtml(gardenFormatDuration(prediction.predictedMs))}</b> · pewność ${escapeHtml(prediction.confidence)} · wsparcie ${Number(prediction.effectiveN).toLocaleString("pl-PL",{maximumFractionDigits:1})}${prediction.lowerBoundSupport?` · potwierdzenia dalszego wzrostu ${prediction.lowerBoundSupport}`:""}</div>`
      : `<div class="garden-model-prediction muted">🧪 Za mało porównywalnych, wiarygodnych wyników — wybieramy test, który dostarczy nowej informacji.</div>`;
    const fastestLine=fastest
      ? `<div class="garden-fastest-known">🏁 Najszybszy znany wynik: <b>${escapeHtml(gardenFormatDuration(fastest.obs.duration))}</b> · ☀️ ${fastest.item.sun} · 💧 ${fastest.item.water} · pH ${Number(fastest.item.ph).toFixed(1)}</div>`
      : `<div class="garden-fastest-known muted">🏁 Brak zakończonego, wiarygodnego pomiaru dla tej sadzonki.</div>`;
    host.innerHTML=`<strong>🔬 Polecany eksperyment — 🧪 Eksperymentalne</strong><div class="garden-recommendation-values">☀️ ${c.sun} · 💧 ${c.water} · pH ${Number(c.ph).toFixed(1)}</div><div><b>${escapeHtml(rec.mode)}</b> · ${escapeHtml(rec.reason)}</div>${modelLine}<div class="muted">Nowe pomiary uwzględniają czas zbioru, odpowiedzi Tak/Nie i ich regularność. Późny zbiór bez obserwacji nie jest traktowany jako wolny wzrost.</div>${fastestLine}<div class="garden-recommendation-actions"><button type="button" class="secondary-btn" data-garden-use-recommendation>Ustaw polecany eksperyment</button>${fastest?`<button type="button" class="secondary-btn" data-garden-use-fastest>Ustaw najszybszą znaną</button>`:""}</div>`;
    const applyValues=candidate=>{
      if (el("garden-sun")) el("garden-sun").value=String(candidate.sun);
      if (el("garden-water")) el("garden-water").value=String(candidate.water);
      if (el("garden-ph")) el("garden-ph").value=Number(candidate.ph).toFixed(1);
      gardenSyncAllManualInputs(); gardenRenderComboStatus();
    };
    host.querySelector("[data-garden-use-recommendation]")?.addEventListener("click",()=>applyValues(c));
    host.querySelector("[data-garden-use-fastest]")?.addEventListener("click",()=>applyValues(fastest.item));
  }

  function gardenRenderRace() {
    const host=el("garden-race");
    if (!host) return;
    const plants=[...new Set([
      ...(gardenData.plants||[]),
      ...(gardenData.results||[]).map(item=>String(item&&item.plant||"").trim()).filter(Boolean)
    ])];
    if (!plants.length) plants.push("Cebula");
    if (!plants.includes(gardenResultsSelectedPlant)) {
      const currentPlant=String(gardenCurrentControls().plant||"").trim();
      gardenResultsSelectedPlant=plants.includes(currentPlant) ? currentPlant : plants[0];
    }
    const selectedSeedling=String(gardenCurrentControls().plant||gardenDraftPlant||"Cebula");
    const tabs=`<div class="garden-selected-seedling">🌱 Wybrana sadzonka: <b>${escapeHtml(selectedSeedling)}</b></div><div class="garden-result-tabs" role="tablist" aria-label="Roślina wyników">${plants.map(plant=>`<button type="button" class="garden-result-tab ${plant===gardenResultsSelectedPlant?"active":""}" data-garden-result-plant="${escapeHtml(plant)}" aria-pressed="${plant===gardenResultsSelectedPlant}">${escapeHtml(plant)}</button>`).join("")}</div>`;
    const groups=new Map();
    (gardenData.results||[]).filter(item=>String(item&&item.plant||"")===gardenResultsSelectedPlant).forEach(item=>{
      if (!item || !Number.isFinite(Number(item.durationMs)) || Number(item.durationMs)<=0) return;
      const key=gardenComboKey(item);
      const current=groups.get(key) || {item,times:[],latest:0,direct:0};
      current.times.push(Number(item.durationMs));
      if(item.modelVersion==="GAME_TIME")current.direct++;
      current.latest=Math.max(current.latest,Number(item.finishedAt)||0);
      groups.set(key,current);
    });
    const rows=[...groups.values()];
    if (!rows.length) {host.innerHTML=`${tabs}<div class="empty">Brak zakończonych pomiarów dla tej rośliny. Po pierwszym zbiorze wynik pojawi się tutaj.</div>`;host.querySelectorAll("[data-garden-result-plant]").forEach(button=>button.addEventListener("click",()=>{gardenResultsSelectedPlant=String(button.dataset.gardenResultPlant||"");gardenRenderRace();}));return;}

    rows.forEach(row=>{
      row.times.sort((a,b)=>a-b);
      row.fastest=row.times[0];
    });
    const resultSort=String(el("garden-race-sort")?.value||"time");
    rows.sort((a,b)=>{
      if (resultSort==="recent") return b.latest-a.latest || a.fastest-b.fastest;
      if (resultSort==="samples") return b.times.length-a.times.length || a.fastest-b.fastest;
      return a.fastest-b.fastest || b.times.length-a.times.length;
    });

    host.innerHTML=`${tabs}<div class="garden-race-list">${rows.map((row,index)=>{
      const item=row.item;
      const times=row.times.map(time=>escapeHtml(gardenFormatDuration(time))).join(" · ");
      const summary=row.times.length===1
        ? "1 zgłoszony zbiór"
        : `${row.times.length} zgłoszone zbiory · najkrótszy zapis ${escapeHtml(gardenFormatDuration(row.fastest))}`;
      const label=index===0&&resultSort==="time" ? "najkrótszy zapis" : `${row.times.length} ${row.times.length===1?"zbiór":"zbiory"}`;
      return `<div class="garden-race-row ${index===0&&resultSort==="time"?"leader":""}"><div class="garden-race-main"><strong>${escapeHtml(item.plant)} · ☀️${item.sun}% 💧${item.water}% pH ${Number(item.ph).toFixed(1)}</strong><div class="garden-race-meta"><span>${summary}${row.direct?` · ${row.direct} z czasem podanym przez grę`:""}</span><span class="garden-result-times">czas${row.times.length===1?"":"y"} zbioru: ${times}</span></div></div><span class="garden-race-label">${escapeHtml(label)}</span></div>`;
    }).join("")}</div>`;
    host.querySelectorAll("[data-garden-result-plant]").forEach(button=>button.addEventListener("click",()=>{
      gardenResultsSelectedPlant=String(button.dataset.gardenResultPlant||"");
      gardenRenderRace();
    }));
  }


  function gardenRenderPlots() {
    const host = el("garden-plots");
    if (!host) return;

    gardenLastPlotStateSignature=(gardenData.active || [])
      .map(item=>{
        const summary=gardenPhaseSummary(item);
        const growingMinute=Math.floor(Math.max(0,Date.now()-Number(item.startedAt||0))/60000);
        return `${item.id}:${gardenDisplayFrame(item,summary)}:${gardenNeedsModelCheck(item,summary) ? 1 : 0}:${growingMinute}`;
      }).join("|");

    const availablePlots=[4,6,8].includes(Number(gardenData.maxPlots))?Number(gardenData.maxPlots):4;
    const highestActivePlot=Math.max(0,...Array.from({length:availablePlots},(_,i)=>i+1).filter(plot=>gardenOwnExperimentForPlot(plot)));
    const visiblePlots=Math.min(availablePlots,Math.max(gardenPlotViewCount,highestActivePlot));
    if(gardenSelectedPlot>visiblePlots)gardenSelectedPlot=1;
    host.classList.toggle("six-plots",visiblePlots===6);
    const plotToggle=document.querySelector("[data-garden-plot-toggle]");
    if (plotToggle) {
      plotToggle.value=String(gardenPlotViewCount);
    }
    host.innerHTML = Array.from({length:visiblePlots},(_,index)=>index+1).map(plot => {
      const active = gardenOwnExperimentForPlot(plot);
      const summary = active ? gardenPhaseSummary(active) : null;
      const growingFor = active
        ? gardenFormatDuration(Date.now()-Number(active.startedAt || 0))
        : "";
      const stats = active
        ? `<span class="garden-plot-stats">
             <span>☀️ ${Number(active.sun)}%</span>
             <span>💧 ${Number(active.water)}%</span>
             <span>🧪 ${Number(active.ph).toFixed(1)}</span>
           </span>
           <span class="garden-plot-time">⏱️ ${escapeHtml(growingFor)}</span>`
        : "";
      const frame = active ? gardenDisplayFrame(active,summary) : null;
      const sprite = active && (frame !== null || active.plant==="Rzeżucha") ? gardenFrameSpriteHtml(frame,"garden-plot-sprite",active.plant) : "";
      const frameBadge = "";
      const needsCheck=active && gardenNeedsModelCheck(active,summary);
      const possibleHarvest=Boolean(active && (gardenReadyReminderDue(active)||(experimentalUiTest("gardenReady")&&plot===gardenSelectedPlot)));
      const plotAttention=possibleHarvest;
      const plotAttentionLabel="Możliwy zbiór";
      const plotQuestion=Boolean(needsCheck&&!possibleHarvest);

      return `
        <button type="button" class="garden-plot ${active ? "growing" : "empty"} ${plot===gardenSelectedPlot ? "active" : ""}" data-garden-plot="${plot}">
          <span class="garden-plot-visual">
            ${sprite}
            ${frameBadge}
            ${stats}
          </span>
          ${plotAttention?`<span class="build-setup-attention garden-plot-attention" aria-label="${plotAttentionLabel}">!</span>`:""}
          ${plotQuestion?`<span class="garden-plot-question" aria-label="Możesz potwierdzić aktualny etap" title="Możesz potwierdzić aktualny etap">?</span>`:""}
          <span class="garden-plot-name">Grządka ${plot}</span>
          <span class="garden-plot-meta">${active ? `${escapeHtml(active.plant)} · ${frame===null?"bez etapu":`etap ${gardenDisplayStage(frame)}`}` : "Pusta"}</span>
        </button>`;
    }).join("");

    host.querySelectorAll("[data-garden-plot]").forEach(button => {
      button.addEventListener("click",()=>{
        gardenSelectedPlot = Number(button.dataset.gardenPlot) || 1;
        gardenRenderPlots();
        gardenRenderEditor();
      });
    });
  }

  function gardenMedian(values) {
    const sorted = (values || [])
      .map(Number)
      .filter(Number.isFinite)
      .sort((a,b)=>a-b);
    if (!sorted.length) return 0;
    const mid = Math.floor(sorted.length/2);
    return sorted.length % 2
      ? sorted[mid]
      : (sorted[mid-1]+sorted[mid])/2;
  }

  function gardenDirectionForDimension(combo,dimension) {
    const rows = (gardenData.results || [])
      .filter(item => item && item.plant === combo.plant)
      .map(item => ({item,obs:gardenObservationForModel(item)}))
      .filter(row => row.obs);

    // Przy kilku pierwszych pomiarach nie udajemy, że znamy optimum.
    if (rows.length < 5) {
      return {direction:"unknown",strength:"",count:rows.length};
    }

    const ranges = {sun:100,water:100,ph:14};
    const other = ["sun","water","ph"].filter(key => key !== dimension);
    const range = ranges[dimension];
    const weighted = [];

    rows.forEach(row => {
      const item=row.item;
      const x = Number(item[dimension]);
      const y = Number(row.obs.duration);
      if (!Number.isFinite(x) || !Number.isFinite(y) || y <= 0) return;

      // Porównania najbardziej podobne w pozostałych dwóch parametrach
      // dostają największą wagę. Dzięki temu np. zmiana pH nie jest
      // mylona z dużą zmianą podlewania.
      let otherDistanceSq = 0;
      other.forEach(key => {
        const diff = (Number(item[key]) - Number(combo[key])) / ranges[key];
        otherDistanceSq += diff*diff;
      });

      const targetDiff = Math.abs(x-Number(combo[dimension]))/range;
      const sourceWeight = Number(row.obs.weight) || 0.5;
      const weight = Math.exp(-10*otherDistanceSq) * Math.exp(-1.5*targetDiff) * sourceWeight;
      if (weight > 0.015) weighted.push({x:x/range,y,w:weight});
    });

    if (weighted.length < 4) {
      return {direction:"unknown",strength:"",count:weighted.length};
    }

    const sw = weighted.reduce((s,p)=>s+p.w,0);
    const sw2 = weighted.reduce((s,p)=>s+p.w*p.w,0);
    const effectiveN = sw2 > 0 ? (sw*sw)/sw2 : 0;
    if (sw <= 0 || effectiveN < 3.2) {
      return {direction:"unknown",strength:"",count:Math.round(effectiveN)};
    }

    const mx = weighted.reduce((s,p)=>s+p.w*p.x,0)/sw;
    const my = weighted.reduce((s,p)=>s+p.w*p.y,0)/sw;
    let varX=0,varY=0,cov=0;
    weighted.forEach(p=>{
      const dx=p.x-mx;
      const dy=p.y-my;
      varX += p.w*dx*dx;
      varY += p.w*dy*dy;
      cov += p.w*dx*dy;
    });

    if (varX < 0.001 || varY <= 0) {
      return {direction:"unknown",strength:"",count:Math.round(effectiveN)};
    }

    const slope = cov/varX; // ms zmiany czasu na pełny zakres suwaka
    const corr = cov/Math.sqrt(varX*varY);
    const typical = gardenMedian(weighted.map(p=>p.y)) || my;
    const effect10 = typical > 0 ? Math.abs(slope)*0.10/typical : 0;

    // Kierunek pokazujemy dopiero, gdy zależność ma sensowną siłę.
    if (!Number.isFinite(corr) || Math.abs(corr) < 0.18 || effect10 < 0.01) {
      return {direction:"unknown",strength:"",count:Math.round(effectiveN)};
    }

    // Dodatni slope = większa wartość wydłuża czas -> idź w dół.
    const direction = slope < 0 ? "more" : "less";
    const confidence = Math.min(1,effectiveN/10) *
      Math.min(1,Math.abs(corr)/0.55) *
      Math.min(1,effect10/0.05);

    let strength = "słaba";
    if (confidence >= 0.62) strength = "mocna";
    else if (confidence >= 0.34) strength = "średnia";

    return {
      direction,
      strength,
      count:Math.round(effectiveN),
      correlation:Math.abs(corr),
      effect10
    };
  }

  function gardenAdviceHtml(combo) {
    const configs = [
      ["sun","☀️ Nasłonecznienie"],
      ["water","💧 Podlewanie"],
      ["ph","🧪 pH"]
    ];
    const completed = (gardenData.results || []).filter(item =>
      item && item.plant === combo.plant && Boolean(gardenObservationForModel(item))
    ).length;

    const rows = configs.map(([key,label]) => {
      const advice = gardenDirectionForDimension(combo,key);
      if (advice.direction === "more") {
        return `<div class="garden-advice-row"><span>${label}</span><strong class="garden-advice-more">więcej →</strong><small>${escapeHtml(advice.strength)} wskazówka</small></div>`;
      }
      if (advice.direction === "less") {
        return `<div class="garden-advice-row"><span>${label}</span><strong class="garden-advice-less">← mniej</strong><small>${escapeHtml(advice.strength)} wskazówka</small></div>`;
      }
      return `<div class="garden-advice-row"><span>${label}</span><strong>?</strong><small>za mało danych</small></div>`;
    }).join("");

    return `
      <div class="garden-advice">
        <div class="garden-advice-title">📊 Kierunek z dotychczasowych badań</div>
        ${rows}
        <div class="garden-advice-note">Na podstawie ${completed} zakończonych ${completed===1 ? "badania" : "badań"} tej rośliny. Tool nie zgaduje optimum — wskazówki zmieniają się wraz z wynikami graczy.</div>
      </div>`;
  }

  function gardenRenderComboStatus() {
    const box = el("garden-combo-status");
    const start = el("garden-start");
    if (!box || !start) return;

    const own = gardenOwnExperimentForPlot(gardenSelectedPlot);
    if (own) return;

    const combo = gardenCurrentControls();
    const result = gardenLatestResultFor(combo);
    const active = gardenActiveFor(combo);
    const lines = [];

    if (result) {
      const manualHint = result.modelVersion==="GAME_TIME" ? ` <small class="garden-manual-hint">czas wzrostu przepisany z gry</small>` : String(result.startSource || "").toUpperCase() === "MANUAL"
        ? ` <small class="garden-manual-hint">🟡 start wpisany ręcznie</small>`
        : "";
      if (gardenUsesAutoModel(result)) {
        const evidence=gardenEvidenceForResult(result);
        const quality=`${evidence.stats.checks.length} raportów · pewność ${evidence.confidence}`;
        if (evidence.hasNotReadyProof) {
          lines.push(`<div class="garden-known">✅ Potwierdzony przedział wzrostu: ${escapeHtml(gardenFormatDuration(evidence.lastNotReadyDuration))}–${escapeHtml(gardenFormatDuration(evidence.duration))} · ${escapeHtml(quality)}${manualHint}</div>`);
        } else if (evidence.harvestedByForecast) {
          lines.push(`<div class="garden-known">✅ Zebrano przed prognozą: ${escapeHtml(gardenFormatDuration(evidence.duration))} · wynik może bezpiecznie skracać model · ${escapeHtml(quality)}${manualHint}</div>`);
        } else if (evidence.lateMismatch) {
          lines.push(`<div class="garden-known">↔️ Etapy nie zgadzały się z prognozą: odbiór po ${escapeHtml(gardenFormatDuration(evidence.duration))} · etapowe obserwacje uczą model niezależnie od spóźnionego zbioru.</div>`);
        } else {
          lines.push(`<div class="garden-known">🕒 Odbiór po prognozie: ${escapeHtml(gardenFormatDuration(evidence.duration))} · bez potwierdzenia dalszego wzrostu nie wydłuża modelu.</div>`);
        }
      } else {
        const observed = gardenObservedDuration(result);
        const observedDuration = observed && Number(observed.duration) > 0
          ? Number(observed.duration)
          : Number(result.durationMs) || 0;
        const observedLabel = observed && observed.source === "READY"
          ? "Czas wg READY"
          : "Czas do zbioru (HARVEST)";
        lines.push(`<div class="garden-known">✅ ${observedLabel}: ${escapeHtml(gardenFormatDuration(observedDuration))}${manualHint}</div>`);
      }
    } else {
      lines.push(`<div>🔬 Brak zapisanego wyniku dla tych ustawień.</div>`);
    }

    lines.push(gardenAdviceHtml(combo));

    if (active.length) {
      active.forEach(item => {
        lines.push(`<div class="garden-reserved">🌱 ${escapeHtml(item.nick)} bada to ustawienie · trwa ${escapeHtml(gardenFormatDuration(Date.now()-Number(item.startedAt || 0)))}</div>`);
      });
      start.textContent = "⚠️ Zacznij mimo rezerwacji";
    } else {
      lines.push(`<div>🟢 Nikt aktualnie nie bada tej kombinacji.</div>`);
      start.textContent = "🌱 Zacznij uprawę";
    }

    box.innerHTML = lines.join("");
    start.disabled = !gardenDataLoaded;
  }

  function gardenRenderEditor() {
    const editor = el("garden-editor");
    if (!editor) return;
    editor.hidden = false;

    const own = gardenOwnExperimentForPlot(gardenSelectedPlot);
    el("garden-editor-title").textContent = `Grządka ${gardenSelectedPlot}`;
    const ownPhaseSummary = own ? gardenPhaseSummary(own) : null;
    el("garden-editor-mode").textContent = own
      ? (gardenUsesAutoModel(own) ? `etap ${gardenDisplayStage(gardenAutoFrame(own))}/10` : own.plant==="Rzeżucha" ? "pomiar wzrostu" : "starszy pomiar")
      : "pusta";

    const controls = [
      el("garden-plant"),el("garden-sun"),el("garden-water"),el("garden-ph"),
      el("garden-sun-input"),el("garden-water-input"),el("garden-ph-input")
    ];
    controls.forEach(control => { if (control) control.disabled = Boolean(own); });

    if (own) {
      el("garden-plant").value = own.plant;
      el("garden-sun").value = String(own.sun);
      el("garden-water").value = String(own.water);
      el("garden-ph").value = Number(own.ph).toFixed(1);
      gardenSyncAllManualInputs();
    } else {
      const plantSelect=el("garden-plant");
      if (plantSelect && [...plantSelect.options].some(option=>option.value===gardenDraftPlant)) {
        plantSelect.value=gardenDraftPlant;
      }
    }

    el("garden-start").hidden = Boolean(own);
    el("garden-finish").hidden = !own;
    const finishTime=el("garden-finish-time");
    if(finishTime){
      finishTime.hidden=!own;
      if(finishTime.dataset.experimentId!==String(own?.id||"")){
        el("garden-finish-hours").value="";el("garden-finish-minutes").value="";
        finishTime.dataset.experimentId=String(own?.id||"");
      }
    }
    el("garden-cancel").hidden = !own;
    el("garden-active-time").hidden = !own;
    gardenRefreshStartTimeControls();

    if (own) {
      const startHint = String(own.startSource || "").toUpperCase() === "MANUAL"
        ? `<div class="garden-start-source-manual">🟡 Start uprawy został wpisany ręcznie.</div>`
        : "";
      el("garden-combo-status").innerHTML =
        `<div class="garden-reserved">🌱 ${escapeHtml(own.plant)} · ☀️ ${own.sun}% · 💧 ${own.water}% · pH ${Number(own.ph).toFixed(1)}</div>${startHint}`;
      gardenUpdateClock();
    } else {
      gardenRenderComboStatus();
    }

    gardenLastPhaseToolsSignature = "";
    gardenRenderPhaseTools(own);
    gardenRenderRecommendation(own);
  }

  function gardenUpdateClock() {
    const box = el("garden-active-time");
    if (!box || box.hidden) return;
    const own = gardenOwnExperimentForPlot(gardenSelectedPlot);
    if (!own) return;
    const age=Math.max(0,Date.now()-Number(own.startedAt || 0));
    if (gardenUsesAutoModel(own)) {
      const frame=gardenAutoFrame(own);
      const stats=gardenCheckStats(own,gardenPhaseSummary(own));
      box.textContent=`⏱️ Rośnie już: ${gardenFormatDuration(age)} · model: etap ${gardenDisplayStage(frame)}/10 · raporty ${stats.yes.length} Tak / ${stats.no.length} Nie`;
      const nextStageRemaining=gardenAutoStageRemaining(own);
      const phaseMinute=Math.floor(nextStageRemaining/60000);
      const phaseSignature=`${own.id}:${frame}:${stats.yes.length}:${stats.no.length}:${gardenNeedsModelCheck(own,gardenPhaseSummary(own))?1:0}:${gardenPendingPhase?.eventId||""}:${phaseMinute}`;
      if (phaseSignature!==gardenLastPhaseToolsSignature) {
        gardenLastPhaseToolsSignature=phaseSignature;
        gardenRenderPhaseTools(own);
      }
      const plotState=(gardenData.active || []).map(item=>{
        const summary=gardenPhaseSummary(item);
        const growingMinute=Math.floor(Math.max(0,Date.now()-Number(item.startedAt||0))/60000);
        return `${item.id}:${gardenDisplayFrame(item,summary)}:${gardenNeedsModelCheck(item,summary) ? 1 : 0}:${growingMinute}`;
      }).join("|");
      if (plotState !== gardenLastPlotStateSignature) gardenRenderPlots();
    } else {
      box.textContent = own.plant==="Rzeżucha" ? `⏱️ Rośnie już: ${gardenFormatDuration(age)} · czas wzrostu do ustalenia` : `⏱️ Starszy pomiar trwa: ${gardenFormatDuration(age)}`;
    }
  }

  function gardenMigrationSnapshot(payload) {
    const experiment = item => ({
      id:String(item&&item.id||""),plant:String(item&&item.plant||""),sun:Number(item&&item.sun||0),
      water:Number(item&&item.water||0),ph:Number(item&&item.ph||0),nick:String(item&&item.nick||""),
      plot:Number(item&&item.plot||0),startedAt:Number(item&&item.startedAt||0),
      finishedAt:Number(item&&item.finishedAt||0),durationMs:Number(item&&item.durationMs||0),
      status:String(item&&item.status||""),startSource:String(item&&item.startSource||""),
      modelVersion:String(item&&item.modelVersion||"")
    });
    const event = item => ({
      eventId:String(item&&item.eventId||""),experimentId:String(item&&item.experimentId||""),
      nick:String(item&&item.nick||""),plot:Number(item&&item.plot||0),plant:String(item&&item.plant||""),
      eventType:String(item&&item.eventType||""),atlasFrame:item&&item.atlasFrame!=null?Number(item.atlasFrame):null,
      observedAt:Number(item&&item.observedAt||0),source:String(item&&item.source||""),
      createdAt:Number(item&&item.createdAt||0),correctionOfEventId:String(item&&item.correctionOfEventId||""),
      expectedFrame:item&&item.expectedFrame!=null?Number(item.expectedFrame):null,answer:String(item&&item.answer||"")
    });
    const sorted = (items,mapper) => (Array.isArray(items)?items:[]).map(mapper)
      .sort((left,right)=>JSON.stringify(left).localeCompare(JSON.stringify(right)));
    return {
      plants:[...(Array.isArray(payload&&payload.plants)?payload.plants:[])].map(String).sort(),
      active:sorted(payload&&payload.active,experiment),
      results:sorted(payload&&payload.results,experiment),
      phases:sorted(payload&&payload.phases,event)
    };
  }

  async function gardenFetchData(options={}) {
    if (
      gardenDataLoaded &&
      !options.force &&
      Date.now() - gardenDataFetchedAt < 60 * 1000
    ) {
      return true;
    }
    let token="";
    if(playerAccountSessionToken())token=await cloudflareEnsureSession();
    const payload = await cloudflareApi("/garden",{token});
    if (!payload || !payload.ok) {
      if (payload && payload.authRequired) {
        await showModuleAccountGate("garden");
        return false;
      }
      throw new Error(payload && payload.error ? payload.error : "Nie udało się pobrać Ogrodu.");
    }
    const serverPhases=Array.isArray(payload.phases) ? payload.phases : [];
    const phases=gardenPendingPhase
      ? [...serverPhases.filter(event=>String(event.eventId||"")!==gardenPendingPhase.eventId),gardenPendingPhase]
      : serverPhases;
    const nextGardenData = {
      plants:Array.isArray(payload.plants) ? payload.plants : ["Cebula"],
      maxPlots:[4,6,8].includes(Number(payload.maxPlots))?Number(payload.maxPlots):4,
      active:Array.isArray(payload.active) ? payload.active : [],
      results:Array.isArray(payload.results) ? payload.results : [],
      phases
    };
    // Odpowiedź Ogrodu przychodzi cyklicznie, często bez żadnej zmiany.
    // Nie przebudowujemy wtedy plotów i edytora, bo resetuje to wybór fazy
    // oraz niepotrzebnie obciąża telefon. Zegar aktualizuje się osobno.
    const nextSignature = JSON.stringify(nextGardenData);
    const changed = nextSignature !== gardenLastRenderSignature;
    gardenData = nextGardenData;
    gardenDataLoaded = true;
    gardenDataFetchedAt = Date.now();
    if (changed) {
      gardenLastRenderSignature = nextSignature;
      gardenRenderPlots();
      gardenRenderEditor();
      gardenRenderRace();
    }
    experimentalUiRefreshAttention();
    return true;
  }

  async function gardenResolveNick() {
    const accountNick = cachedAccountNick();
    if (accountNick) return accountNick;
    const saved = localStorage.getItem(NICK_KEY) || "";
    const entered = window.prompt("Podaj nick, do którego przypisać tę uprawę:",saved);
    if (entered === null) return "";
    const nick = String(entered || "").trim();
    if (nick) localStorage.setItem(NICK_KEY,nick);
    return nick;
  }

  async function gardenRecordGameTime(event) {
    event.preventDefault();
    const status=el("garden-result-status"),button=el("garden-result-save");
    if(button.disabled)return;
    const hours=Number(el("garden-result-hours").value),minutes=Number(el("garden-result-minutes").value);
    const durationMs=(hours*60+minutes)*60000;
    if(!Number.isSafeInteger(hours)||!Number.isSafeInteger(minutes)||hours<0||minutes<0||minutes>59||durationMs<60000||durationMs>30*86400000){status.textContent="Podaj czas od 1 minuty do 720 godzin.";return;}
    button.disabled=true;
    try {
      const nick=await gardenResolveNick();if(!nick)return;
      status.textContent="Zapisuję wynik…";
      await gardenPostAction("gardenResult",{nick,plant:el("garden-result-plant").value,
        sun:Number(el("garden-result-sun").value),water:Number(el("garden-result-water").value),ph:Number(el("garden-result-ph").value),durationMs});
      status.textContent=`✅ Zapisano czas z gry: ${gardenFormatDuration(durationMs)}.`;
      gardenResultsSelectedPlant=el("garden-result-plant").value;
      await gardenFetchData({force:true});
    }catch(err){status.textContent=`❌ ${err.message||"Nie udało się zapisać wyniku."}`;}
    finally{button.disabled=false;}
  }

  async function gardenStartCultivation() {
    const button = el("garden-start");
    const status = el("garden-action-status");
    if (!button || button.disabled) return;

    const nick = await gardenResolveNick();
    if (!nick) return;

    // Ostatnie zabezpieczenie przed wysłaniem: nawet jeśli telefon nie zdążył
    // wywołać blur/change, bierzemy dokładnie wartości widoczne w polach.
    gardenCommitAllManualInputs();
    const combo = gardenCurrentControls();
    const growthPrediction=gardenKernelPrediction(combo);
    const estimatedDurationMs=growthPrediction&&Number.isFinite(Number(growthPrediction.predictedMs))
      ? Number(growthPrediction.predictedMs)
      : GARDEN_AUTO_MODEL_HOURS*60*60*1000;
    // Nowe badania startują wyłącznie od czasu potwierdzonego przez backend.
    // Dzięki temu porównanie automatycznych etapów nie zależy od ręcznej daty.
    const timing = {startMode:"now"};

    button.disabled = true;
    if (status) status.textContent = "⏳ Sprawdzam i rozpoczynam uprawę…";

    const request = async forceDuplicate => gardenPostAction("gardenStart",{
      ...combo,
      plot:gardenSelectedPlot,
      nick,
      ...timing,
      modelVersion:GARDEN_AUTO_MODEL_VERSION,
      estimatedDurationMs,
      sessionToken:playerAccountSessionToken() || "",
      forceDuplicate:forceDuplicate ? "1" : "0"
    });

    let overlayActive = false;
    const showStartOverlay = () => {
      if (overlayActive) return;
      criticalOperationStart(
        "🌱 Rozpoczynam uprawę…",
        "Zapisuję rezerwację i przygotowuję grządkę. Poczekaj, aż pojawi się sadzonka."
      );
      overlayActive = true;
    };
    const hideStartOverlay = () => {
      if (!overlayActive) return;
      criticalOperationFinish();
      overlayActive = false;
    };

    try {
      showStartOverlay();
      let result = await request(false);

      if (result && result.duplicate) {
        // Najpierw pokazujemy aktualną rezerwację, a dopiero potem pozwalamy
        // użytkownikowi świadomie rozpocząć duplikat.
        const active = Array.isArray(result.active) ? result.active : [];
        gardenData.active = [
          ...(gardenData.active || []).filter(item => gardenComboKey(item)!==gardenComboKey(combo)),
          ...active
        ];
        gardenRenderComboStatus();
        hideStartOverlay();

        const who = active.map(item=>item.nick).filter(Boolean).join(", ") || "Inny gracz";
        const accepted = window.confirm(`${who} bada już to ustawienie.\n\nInformacja o rezerwacji jest pokazana nad przyciskiem. Czy mimo to chcesz rozpocząć własną uprawę?`);
        if (!accepted) {
          if (status) status.textContent = "";
          return;
        }

        showStartOverlay();
        result = await request(true);
      }

      if (!result || !result.ok) {
        throw new Error(result && result.error ? result.error : "Nie udało się rozpocząć uprawy.");
      }

      gardenSetLocalPlot(gardenSelectedPlot,{
        id:result.experiment.id,
        ownerToken:result.ownerToken || ""
      });
      if (status) status.textContent = "";

      // Overlay znika dopiero po ponownym pobraniu danych i wyrenderowaniu
      // stanu „rośnie”, dzięki czemu nie da się kliknąć drugi raz zanim
      // użytkownik zobaczy sadzonkę.
      await gardenFetchData({force:true});
      if (status) status.textContent = combo.plant==="Rzeżucha" ? "✅ Zapisano zasadzenie Rzeżuchy. Czas wzrostu jest szacunkiem eksperymentalnym." : "✅ Posadzono. Narzędzie pokazuje etap 1 i będzie zmieniać go automatycznie.";
      if(combo.plant!=="Rzeżucha") achievementTrack([/ziemniak/i.test(combo.plant)?"garden_plant_potato":"garden_plant_onion"]);
      gardenRenderPlots();
      gardenRenderEditor();
    } catch (err) {
      if (status) status.textContent = `❌ ${err && err.message ? err.message : "Błąd."}`;
    } finally {
      hideStartOverlay();
      gardenRenderComboStatus();
    }
  }

  async function gardenFinishCultivation() {
    const own = gardenOwnExperimentForPlot(gardenSelectedPlot);
    if (!own) return;
    const hoursInput=el("garden-finish-hours"),minutesInput=el("garden-finish-minutes");
    const hasGameTime=Boolean(hoursInput?.value||minutesInput?.value);
    let gameDurationMs;
    if(hasGameTime){
      const hours=Number(hoursInput.value||0),minutes=Number(minutesInput.value||0);
      gameDurationMs=(hours*60+minutes)*60000;
      if(!hoursInput.reportValidity()||!minutesInput.reportValidity()||!Number.isSafeInteger(hours)||!Number.isSafeInteger(minutes)||gameDurationMs<60000||gameDurationMs>30*86400000){
        el("garden-action-status").textContent="Podaj czas wzrostu od 1 minuty do 720 godzin.";return;
      }
    }
    if (!window.confirm("Potwierdź, że roślina w grze już wyrosła i została zebrana.")) return;

    const status = el("garden-action-status");
    if (status) status.textContent = "⏳ Zapisuję czas wzrostu…";

    criticalOperationStart(
      "🧺 Zapisuję zbiór…",
      "Zapisuję czas wzrostu i odświeżam grządkę. Poczekaj na zakończenie operacji."
    );

    try {
      const result = await gardenPostAction("gardenFinish",{
        id:own.id,
        ...(hasGameTime?{gameDurationMs}:{}),
        ownerToken:own.ownerToken || "",
        sessionToken:playerAccountSessionToken() || ""
      });
      if (!result || !result.ok) throw new Error(result && result.error ? result.error : "Nie udało się zapisać wyniku.");
      gardenSetLocalPlot(gardenSelectedPlot,null);
      if (status) status.textContent = `✅ Zapisano wynik: ${gardenFormatDuration(result.durationMs)}.`;
      await gardenFetchData({force:true});
      if (own.plant!=="Rzeżucha" && Number(result.durationMs)>=40*60*60*1000) achievementTrack([/ziemniak/i.test(own.plant)?"garden_harvest_potato":"garden_harvest_onion"]);
      gardenRenderPlots();
      gardenRenderEditor();
    } catch (err) {
      if (status) status.textContent = `❌ ${err && err.message ? err.message : "Błąd."}`;
    } finally {
      criticalOperationFinish();
    }
  }

  async function gardenCancelCultivation() {
    const own = gardenOwnExperimentForPlot(gardenSelectedPlot);
    if (!own) return;
    if (!window.confirm("Anulować tę uprawę? Nie zostanie zapisana jako wynik.")) return;

    const status = el("garden-action-status");
    if (status) status.textContent = "⏳ Anuluję uprawę…";

    criticalOperationStart(
      "🗑️ Anuluję uprawę…",
      "Usuwam aktywną rezerwację i odświeżam grządkę. Poczekaj na zakończenie operacji."
    );

    try {
      const result = await gardenPostAction("gardenCancel",{
        id:own.id,
        ownerToken:own.ownerToken || "",
        sessionToken:playerAccountSessionToken() || ""
      });
      if (!result || !result.ok) throw new Error(result && result.error ? result.error : "Nie udało się anulować uprawy.");
      gardenSetLocalPlot(gardenSelectedPlot,null);
      if (status) status.textContent = "✅ Uprawa anulowana.";
      await gardenFetchData({force:true});
      gardenRenderPlots();
      gardenRenderEditor();
    } catch (err) {
      if (status) status.textContent = `❌ ${err && err.message ? err.message : "Błąd."}`;
    } finally {
      criticalOperationFinish();
    }
  }

  async function gardenLiveRefresh() {
    if (activeToolModule !== "garden") return false;
    if (gardenLiveRefreshInFlight) return gardenLiveRefreshInFlight;

    gardenLiveRefreshInFlight = gardenFetchData({force:false})
      .catch(err => {
        console.warn("Ogród — odświeżenie na żywo:",err);
        return false;
      })
      .finally(() => {
        gardenLiveRefreshInFlight = null;
      });

    return gardenLiveRefreshInFlight;
  }

  function setupGarden() {
    if (!el("garden-plots")) return;

    ["sun","water","ph"].forEach(kind => {
      const range = el(`garden-${kind}`);
      const input = el(`garden-${kind}-input`);

      range?.addEventListener("input",()=>{
        gardenSyncManualInput(kind,"range");
        if (kind === "water") gardenTrackWaterEasterEgg(range.value);
        gardenScheduleEditorRender();
      });
      range?.addEventListener("change",()=>{
        gardenSyncManualInput(kind,"range");
        gardenFlushEditorRender();
      });

      // Pole ręczne i suwak są synchronizowane natychmiast po każdym znaku.
      input?.addEventListener("input",()=>{
        gardenSyncManualInputLive(kind);
      });
      input?.addEventListener("change",()=>{
        gardenSyncManualInput(kind,"input");
        gardenRenderComboStatus();
      });
      input?.addEventListener("blur",()=>{
        gardenSyncManualInput(kind,"input");
        gardenRenderComboStatus();
      });
      input?.addEventListener("keydown",event=>{
        if (["-","+","e","E"].includes(event.key)) {
          event.preventDefault();
          return;
        }
        if (kind !== "ph" && [".",","].includes(event.key)) {
          event.preventDefault();
          return;
        }
        if (event.key !== "Enter") return;
        event.preventDefault();
        gardenSyncManualInput(kind,"input");
        gardenRenderComboStatus();
        input.blur();
      });
    });

    const rememberGardenPlant=()=>{
      const plant=String(el("garden-plant")?.value||"").trim();
      if (plant) {
        gardenDraftPlant=plant;
        gardenResultsSelectedPlant=plant;
      }
      gardenRenderEditor();
      gardenRenderRace();
    };
    el("garden-plant")?.addEventListener("input",rememberGardenPlant);
    el("garden-plant")?.addEventListener("change",rememberGardenPlant);

    [el("garden-start-now"),el("garden-start-earlier")].forEach(radio => {
      radio?.addEventListener("change",()=>{
        gardenRefreshStartTimeControls();
        const status = el("garden-action-status");
        if (status) status.textContent = "";
      });
    });
    el("garden-start-datetime")?.addEventListener("change",()=>{
      const input = el("garden-start-datetime");
      if (!input) return;
      input.max = gardenLocalDateTimeValue(Date.now());
      if (input.value && new Date(input.value).getTime() > Date.now()) {
        input.value = input.max;
      }
    });

    el("garden-start")?.addEventListener("click",gardenStartCultivation);
    el("garden-result-form")?.addEventListener("submit",gardenRecordGameTime);
    el("garden-finish")?.addEventListener("click",gardenFinishCultivation);
    el("garden-cancel")?.addEventListener("click",gardenCancelCultivation);
    el("garden-open-phase-picker")?.addEventListener("click",()=>{
      const picker=el("garden-phase-picker");
      if (picker) picker.hidden=!picker.hidden;
    });
    el("garden-race-sort")?.addEventListener("change",gardenRenderRace);
    el("garden-ready")?.addEventListener("click",gardenRecordReady);
    document.querySelector("[data-garden-plot-toggle]")?.addEventListener("change",event=>{
      gardenPlotViewCount=Number(event.target.value);
      localStorage.setItem(GARDEN_PLOT_VIEW_KEY,String(gardenPlotViewCount));
      gardenRenderPlots();
      gardenRenderEditor();
    });
    gardenRenderPlots();
    gardenRenderEditor();

  }

  async function openGardenModule() {
    if (!gardenDataLoaded) {
      showModuleLoading("garden","🌱 Ładowanie Ogrodu…","Pobieram aktywne uprawy, rezerwacje i zapisane wyniki.");
    }

    if (!(await ensureModuleAccess("garden",{force:false}))) return;

    // Przy ponownym wejściu nie chowamy działającego Ogrodu za loaderem.
    // Pokazujemy ostatni stan od razu, a świeże dane dociągamy w tle.
    if (gardenDataLoaded) {
      showToolView("garden-view","garden");
      gardenRenderPlots();
      gardenRenderEditor();

      if (!moduleOpenInFlight.garden) {
        moduleOpenInFlight.garden = gardenFetchData({force:false});
        moduleOpenInFlight.garden
          .catch(err => {
            console.warn("Nie udało się odświeżyć Ogrodu w tle:",err);
          })
          .finally(() => {
            moduleOpenInFlight.garden = null;
          });
      }
      return;
    }

    if (!moduleOpenInFlight.garden) {
      moduleOpenInFlight.garden = gardenFetchData({force:true});
    }
    try {
      const ok = await moduleOpenInFlight.garden;
      if (!ok) return;
    } finally {
      moduleOpenInFlight.garden = null;
    }

    showToolView("garden-view","garden");
    gardenRenderPlots();
    gardenRenderEditor();

  }

  async function openBuildModule() {
    if (!buildListsLoaded) {
      showModuleLoading(
        "builds",
        "🛠 Ładowanie Buildów...",
        "Pobieram aktualne publiczne buildy i dane Twojego konta."
      );
    }

    if (
      !(await ensureModuleAccess(
        "builds",
        {force:false}
      ))
    ) {
      return;
    }

    // Lista już istnieje: pokaż ją natychmiast i odśwież po cichu.
    if (buildListsLoaded) {
      showToolView("builds-view","builds");
      renderBuildAccountState();
      renderBuildLists();

      if (!moduleOpenInFlight.builds) {
        moduleOpenInFlight.builds = fetchBuildLists(false);
        moduleOpenInFlight.builds
          .catch(err => {
            console.warn("Nie udało się odświeżyć Buildów w tle:",err);
          })
          .finally(() => {
            moduleOpenInFlight.builds = null;
          });
      }
      return;
    }

    if (!moduleOpenInFlight.builds) {
      moduleOpenInFlight.builds = (async () => {
        const hasSession =
          Boolean(playerAccountSessionToken());

        if (hasSession) {
          try {
            await playerAccountStatus();
          } catch (err) {}
        }

        renderBuildAccountState();

        await fetchBuildLists(false);
      })();
    }

    try {
      await moduleOpenInFlight.builds;
    } finally {
      moduleOpenInFlight.builds = null;
    }

    showToolView("builds-view","builds");
    renderBuildAccountState();
    renderBuildLists();
  }


  // ============================================================
  // v21.00.2 — PvP Lab / symulacje (jawnie eksperymentalny)
  // Znane reguły są odtwarzane wprost, a brakujące elementy silnika
  // pozostają parametrami użytkownika. Nie jest to klon backendu gry.
  // ============================================================
  // Pełny log Doktora Spirytusa (balance v6-2026-10-01-pve20-r4)
  // potwierdza równomierną eskalację także po T11. Wartości odpowiadają
  // dokładnie polu `escalation` raportowanemu przez grę dla tur 1–20.
  // Pełny log PvP RoQ–Piecyk potwierdza silną eskalację od T12 do T20.
  // Bossowie zachowują łagodną tabelę (potwierdzone logami Ojca Chrzestnego).
  const PVP_ESCALATION = [3,7,10,13,16,20,23,26,29,33,36,59,82,106,129,152,175,199,222,245];
  const PVP_BOSS_ESCALATION = [3,7,10,13,16,20,23,26,29,33,36,39,42,46,49,52,55,59,62,65];

  function pvpEscalationForRound(round,first,second) {
    const boss=first?.source?.boss===true || second?.source?.boss===true;
    const table=boss ? PVP_BOSS_ESCALATION : PVP_ESCALATION;
    return 1+(table[Math.max(0,Math.min(19,round-1))]||0)/100;
  }
  let pvpGeneratedPresetsCache = null;

  function buildSimulationReadiness(source) {
    const missing = [];
    if (!source || typeof source !== "object") return {ok:false,missing:["build"]};

    if (source.simulationUnavailable) return {ok:false,missing:[source.simulationUnavailable]};

    // Przeciwnik odtworzony z pełnego logu walki nie potrzebuje sztucznego
    // drzewka perków. Log zawiera jego końcowe ATK/DEF/HP oraz wszystkie
    // efektywne statystyki PvP używane przez symulator.
    if (source.exactCombat || source.estimatedCombat) {
      const exact=source.exactCombat || source.estimatedCombat;
      const primary=exact.primary || {};
      const stats=exact.stats || {};
      if (!Number.isInteger(Number(exact.level)) || Number(exact.level)<1) missing.push("poziom bojowy NPC");
      if (![primary.attack,primary.defense,primary.hp].every(value=>Number.isFinite(Number(value)) && Number(value)>0)) {
        missing.push("ATK / DEF / HP NPC z logu walki");
      }
      if (![stats.accuracy,stats.initiative,stats.critChance,stats.damageReduction].every(value=>Number.isFinite(Number(value)))) {
        missing.push("pełne statystyki PvP NPC z logu walki");
      }
      return {ok:missing.length===0,missing};
    }

    const profile = buildProfileStats(source);
    const attrs = source.attributes || {};
    BUILD_ATTR_ORDER.forEach(attrKey=>{
      const value = Number(attrs[attrKey]);
      if (!Number.isInteger(value) || value < 0 || value > 50) {
        missing.push(`atrybut ${BUILD_ATTRS[attrKey].name}`);
      }
    });

    const usedAttributePoints = BUILD_ATTR_ORDER.reduce(
      (sum,attrKey) => sum + (Number.isFinite(Number(attrs[attrKey])) ? Number(attrs[attrKey]) : 0),
      0
    );
    BUILD_ATTR_ORDER.forEach(attrKey=>{
      const value = Math.max(0,Math.min(50,Number(attrs[attrKey])||0));
      const tiers = Math.min(10,Math.floor(value/5));
      const perks = source.perks && source.perks[attrKey] ? source.perks[attrKey] : {};
      for (let tier=1; tier<=tiers; tier++) {
        if (perks[tier] !== "A" && perks[tier] !== "B") {
          missing.push(`${BUILD_ATTRS[attrKey].name}: wybór perka T${tier}`);
        }
      }
    });

    const profileLabels = {
      combatAttack:"ATK startowe w walce",
      combatDefense:"DEF startowe w walce",
      combatHp:"HP startowe w walce"
    };
    Object.keys(profileLabels).forEach(keyName=>{
      if (!profile.provided || !profile.provided[keyName]) missing.push(profileLabels[keyName]);
    });
    if (!profile.bonusesConfirmed) missing.push("potwierdzenie pełnych bonusów PvP itemów/setu/akcesoriów/gangu");

    try {
      const calculated = buildCalculateStats(source);
      const primary = buildFinalPrimaryStats(calculated);
      if (![primary.attack,primary.defense,primary.hp].every(v=>Number.isFinite(v) && v>0)) {
        missing.push("obliczalne Atak / Obrona / HP");
      }
    } catch (err) {
      missing.push("obliczalne statystyki końcowe");
    }

    return {ok:missing.length===0,missing:[...new Set(missing)]};
  }

  function pvpPresetAllocate(level,weights) {
    const target = Math.min(250,2*level);
    const cap = Math.min(50,level);
    const values = weights.map(()=>0);
    let left = target;
    while (left>0) {
      let best = -1, bestScore = -Infinity;
      weights.forEach((weight,index)=>{
        if (values[index] >= cap) return;
        const desired = target * weight / weights.reduce((a,b)=>a+b,0);
        const score = desired - values[index] + weight*0.001;
        if (score > bestScore) { bestScore=score; best=index; }
      });
      if (best<0) break;
      values[best]++;
      left--;
    }
    return values;
  }

  function pvpPresetBonus(source,name,key,value,percent=true) {
    return {source:`Preset · ${source}`,name,key,value,percent};
  }

  // Przeciwnicy treningowi używają realnych bonusów akcesoriów ze sklepu
  // (katalog z 2.09.2026). Tier rośnie wraz z poziomem, bo API sklepu nie
  // podaje osobnego wymogu levelu dla przedmiotu.
  const PVP_PRESET_GEAR = {
    offense:[
      ["Bandana Grzmotu",[["attackPct",6.6],["armorPen",7.5],["accuracy",4.8],["critDmg",36]]],
      ["Pas Pękniętej Apteczki",[["maxHpPct",7.5],["damageReduction",3.6],["defensePct",12.3],["healingReduction",10.5]]],
      ["Sygnet Twardej Pięści",[["counter",10.8],["critChance",12.9],["doubleStrike",8.1],["lifesteal",10.8]]]
    ],
    bruiser:[
      ["Bandana Łowcy Głów",[["attackPct",6.6],["armorPen",7.5],["accuracy",4.8],["execute",4.2]]],
      ["Pas Obitej Szczęki",[["maxHpPct",7.5],["damageReduction",3.6],["critResist",10.5],["stunResist",10.5]]],
      ["Sygnet Cichego Ciosu",[["evasion",4.8],["critChance",12.9],["lifesteal",10.8],["stun",8.1]]]
    ],
    skirmish:[
      ["Bandana Refleksu",[["attackPct",6.6],["armorPen",7.5],["accuracy",4.8],["firstStrike",4.2]]],
      ["Pas Zbitego Boku",[["maxHpPct",7.8],["damageReduction",3.6],["critResist",10.5],["bleedResist",11.1]]],
      ["Sygnet Szybkiej Ręki",[["evasion",4.8],["doubleStrike",8.1],["counter",10.8],["lifesteal",10.8]]]
    ]
  };

  const PVP_PRESET_GEAR_BY_TIER = {
    offense:[
      PVP_PRESET_GEAR.offense,
      [["Bandana Łamacza Szczęk",[["attackPct",12.1],["armorPen",13.75],["accuracy",8.8],["critDmg",66]]],["Pas Fałszywego Medyka",[["maxHpPct",13.75],["damageReduction",6.6],["defensePct",22.55],["healingReduction",19.25]]],["Sygnet Ulicznego Łowcy",[["critChance",23.65],["doubleStrike",14.85],["evasion",8.8],["lifesteal",19.8]]]],
      [["Bandana Nokautu",[["attackPct",16.5],["armorPen",18.75],["accuracy",12],["critDmg",90]]],["Pas Zatrutej Igły",[["maxHpPct",18.75],["damageReduction",9],["defensePct",30.75],["healingReduction",26.25]]],["Sygnet Nocnego Rzeźnika",[["critChance",32.25],["doubleStrike",20.25],["evasion",12],["lifesteal",27]]]],
      [["Bandana Ciężkiej Pięści",[["attackPct",18.7],["armorPen",21.25],["accuracy",13.6],["critDmg",102]]],["Pas Bez Znieczulenia",[["maxHpPct",21.25],["damageReduction",10.2],["defensePct",34.85],["healingReduction",29.75]]],["Sygnet Ulicznej Zemsty",[["counter",30.6],["critChance",36.55],["doubleStrike",22.95],["lifesteal",30.6]]]],
      [["Bandana Tytanicznego Ciosu",[["attackPct",20.9],["armorPen",23.75],["accuracy",15.2],["critDmg",114]]],["Pas Końca Kuracji",[["maxHpPct",23.75],["damageReduction",11.4],["defensePct",38.95],["healingReduction",33.25]]],["Sygnet Ostatniej Odpłaty",[["counter",34.2],["critChance",40.85],["doubleStrike",25.65],["lifesteal",34.2]]]]
    ],
    bruiser:[
      PVP_PRESET_GEAR.bruiser,
      [["Bandana Ulicznego Kata",[["attackPct",12.1],["armorPen",13.75],["accuracy",8.8],["execute",7.7]]],["Pas Twardego Karku",[["maxHpPct",13.75],["damageReduction",6.6],["critResist",19.25],["stunResist",19.25]]],["Sygnet Brudnego Nokautu",[["evasion",8.8],["critChance",23.65],["lifesteal",19.8],["stun",14.85]]]],
      [["Bandana Wyroku",[["attackPct",16.5],["armorPen",18.75],["accuracy",12],["execute",10.5]]],["Pas Żelaznej Gardy",[["maxHpPct",18.75],["damageReduction",9],["critResist",26.25],["stunResist",26.25]]],["Sygnet Krwawego Rabusia",[["evasion",12],["critChance",32.25],["lifesteal",27],["stun",20.25]]]],
      [["Bandana Skazańca",[["attackPct",18.7],["armorPen",21.25],["accuracy",13.6],["execute",11.9]]],["Pas Niezłomnego Bramkarza",[["maxHpPct",21.25],["damageReduction",10.2],["critResist",29.75],["stunResist",29.75]]],["Sygnet Nocnego Oprawcy",[["evasion",13.6],["critChance",36.55],["lifesteal",30.6],["stun",22.95]]]],
      [["Bandana Egzekucji",[["attackPct",20.9],["armorPen",23.75],["accuracy",15.2],["execute",13.3]]],["Pas Ostatniego Bastionu",[["maxHpPct",23.75],["damageReduction",11.4],["critResist",33.25],["stunResist",33.25]]],["Sygnet Wiecznego Nokautu",[["evasion",15.2],["critChance",40.85],["lifesteal",34.2],["stun",25.65]]]]
    ],
    skirmish:[
      PVP_PRESET_GEAR.skirmish,
      [["Bandana Pierwszej Krwi",[["attackPct",12.1],["armorPen",13.75],["accuracy",8.8],["firstStrike",7.7]]],["Pas Polowego Opatrunku",[["bleedResist",20.35],["damageReduction",6.6],["defensePct",21.45],["maxHpPct",14.3]]],["Sygnet Brudnej Kontry",[["evasion",8.8],["doubleStrike",14.85],["counter",19.8],["lifesteal",19.8]]]],
      [["Bandana Zasadzki",[["attackPct",16.5],["armorPen",18.75],["accuracy",12],["firstStrike",10.5]]],["Pas Zszytego Boku",[["bleedResist",27.75],["damageReduction",9],["defensePct",29.25],["maxHpPct",19.5]]],["Sygnet Ulicznego Rewanżu",[["evasion",12],["doubleStrike",20.25],["counter",27],["lifesteal",27]]]],
      [["Bandana Bez Ostrzeżenia",[["attackPct",18.7],["armorPen",21.25],["accuracy",13.6],["firstStrike",11.9]]],["Pas Nie do Zdarcia",[["maxHpPct",22.1],["damageReduction",10.2],["critResist",29.75],["bleedResist",31.45]]],["Sygnet Krwawego Odwetu",[["evasion",13.6],["doubleStrike",22.95],["counter",30.6],["lifesteal",30.6]]]],
      [["Bandana Pierwszego Ciosu",[["attackPct",20.9],["armorPen",23.75],["accuracy",15.2],["firstStrike",13.3]]],["Pas Ostatniej Twierdzy",[["maxHpPct",24.7],["damageReduction",11.4],["critResist",33.25],["bleedResist",35.15]]],["Sygnet Wiecznego Odwetu",[["evasion",15.2],["doubleStrike",25.65],["counter",34.2],["lifesteal",34.2]]]]
    ]
  };

  function pvpPresetGearBonuses(style,tier) {
    const items = (PVP_PRESET_GEAR_BY_TIER[style] || [])[tier-1] || [];
    return items.flatMap(([name,stats]) =>
      stats.map(([key,value]) => pvpPresetBonus(`Wyposażenie · ${name}`,name,key,value,true))
    );
  }

  function pvpGeneratedPresets() {
    if (pvpGeneratedPresetsCache) return pvpGeneratedPresetsCache;
    const archetypes = [
      {
        id:"offense",role:"napastnik",weights:[3.8,1.5,1.4,1.7,3.6],choices:"ABBA",
        names:["Bolek Bimberek","Włodek Wyrwa","Rysiek Rozwałka","Zdzichu Zawał","Grzesiu Grzmot","Mirek Młot","Franek Furia","Darek Dynamit","Wiesiek Wycisk"],
        description:"Wszechstronny napastnik: obrażenia, przebicie i krytyki, ale z punktami w Żywotność oraz Wytrzymałość.",
        primary:(level,tier)=>({attack:Math.round(100+level*5.7+tier*17),defense:Math.round(150+level*6.2+tier*25),hp:Math.round(330+level*27+tier*75)})
      },
      {
        id:"bruiser",role:"twardziel",weights:[2.1,3.7,1.3,3.7,2.8],choices:"BAAB",
        names:["Heniek Hart","Czesiek Cegła","Mietek Murem","Józek Żelazo","Wacek Wał","Bogdan Barykada","Tadzio Twardy","Roman Rykoszet","Stefan Schron"],
        description:"Twardziel z realną presją: odporności i redukcje, lecz także celność, ogłuszenie oraz Egzekucja.",
        primary:(level,tier)=>({attack:Math.round(85+level*4.5+tier*12),defense:Math.round(175+level*8.7+tier*35),hp:Math.round(450+level*31+tier*90)})
      },
      {
        id:"skirmish",role:"uliczny spryciarz",weights:[2.5,1.6,3.4,2.2,3.3],choices:"ABAB",
        names:["Dżesika Drybling","Krycha Kontra","Andrzej Antylopa","Basia Błysk","Norbert Nurek","Kinga Kropelka","Madzia Migawka","Olek Odbicie","Patryk Półcień"],
        description:"Zwinny mieszaniec: unik, kontra i podwójne uderzenie, wsparty Precją oraz zdrowiem na dłuższą walkę.",
        primary:(level,tier)=>({attack:Math.round(95+level*5.1+tier*14),defense:Math.round(145+level*7.1+tier*26),hp:Math.round(360+level*27.5+tier*78)})
      }
    ];

    const out = [];
    const levels=[30,35,40,45,50,55,60,65,70];
    levels.forEach((level,levelIndex)=>{
      const tier=Math.min(5,1+Math.floor(levelIndex/2));
      archetypes.forEach((arch,archIndex)=>{
        const values = pvpPresetAllocate(level,arch.weights);
        const attributes = {};
        const perks = {};
        BUILD_ATTR_ORDER.forEach((attrKey,index)=>{
          attributes[attrKey] = values[index];
          perks[attrKey] = {};
          const tiers = Math.min(10,Math.floor(values[index]/5));
          for (let tier=1;tier<=tiers;tier++) {
            perks[attrKey][tier] = arch.choices[(tier+index+archIndex)%arch.choices.length];
          }
        });
        const primary=arch.primary(level,tier);
        const profile = {
          attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
          combatAttack:primary.attack,
          combatDefense:primary.defense,
          combatHp:primary.hp,
          provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
          bonusesConfirmed:true
        };
        const bonuses=pvpPresetGearBonuses(arch.id,tier);
        const equipment=(PVP_PRESET_GEAR_BY_TIER[arch.id][tier-1] || []).map(item=>item[0]).join(" · ");
        out.push({
          id:`preset-${level}-${arch.id}`,
          name:`${arch.names[levelIndex]} · Lvl ${level}`,
          authorNick:"MenelWars Tools · przeciwnik",
          ownerNick:"",
          public:false,
          level,
          attributes,perks,profile,bonuses,
          description:`${arch.description} Wyposażenie T${tier}: ${equipment}. Statystyki startowe walki: ${primary.attack} ATK · ${primary.defense} DEF · ${primary.hp} HP.`
        });
      });
    });

    // Nagła Śmierć została zachowana jako profil treningowy.
    out.push({
      id:"rewir-17-nagla-smierc",
      name:"Nagła Śmierć · Lvl 14 · Rewiry",
      authorNick:"MenelWars · Rewiry",
      ownerNick:"",
      public:false,
      level:14,
      attributes:{strength:0,endurance:0,agility:0,vitality:0,precision:0},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:847,combatDefense:661,combatHp:2060,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:14,
        primary:{attack:847,defense:661,hp:2060},
        stats:{
          accuracy:126.5,initiative:18.9,firstStrike:13.3,
          critChance:51.2,critDmg:94.5,execute:10,lifesteal:8,
          armorPen:33.5,stun:21.2,bleed:54.8,bleedDamage:40,
          evasion:15.7,doubleStrike:19.5,counter:11.7,
          healingReduction:31.2,damageReduction:18,
          critResist:17.2,stunResist:17.2,bleedResist:13.5,
          hpRegen:4.1
        }
      },
      boss:true,
      description:"Dokładny przeciwnik z Rewirów odtworzony z logu walki: 847 ATK · 661 DEF · 2060 HP. Statystyki efektów i odporności pochodzą bezpośrednio z gry."
    });

    out.push({
      id:"boss-18-pan-pawel",
      name:"Pan Paweł · Lvl 15 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:15,
      attributes:{strength:41,endurance:43,agility:47,vitality:35,precision:43},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:751,combatDefense:867,combatHp:2388,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:15,
        defenseK:264,
        primary:{attack:751,defense:867,hp:2388},
        stats:{
          accuracy:110.5,initiative:15.9,firstStrike:10.8,
          critChance:38.6,critDmg:56.1,execute:8.5,lifesteal:18.5,
          armorPen:18.8,stun:27.2,bleed:35,bleedDamage:0,
          evasion:26.5,doubleStrike:23.5,counter:14.1,
          healingReduction:50,damageReduction:20.2,
          critResist:24.2,stunResist:20.2,bleedResist:39.5,
          hpRegen:12.3
        }
      },
      boss:true,
      description:"Dokładny boss odtworzony z dwóch logów walki: 751 ATK · 867 DEF · 2388 HP. Wszystkie efektywne statystyki PvP pochodzą bezpośrednio z gry."
    });

    out.push({
      id:"boss-19-mateusz-rowerzysta",
      name:"Mateusz Rowerzysta · Lvl 16 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:16,
      attributes:{strength:43,endurance:51,agility:35,vitality:45,precision:45},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:765,combatDefense:980,combatHp:2882,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:16,
        defenseK:299,
        primary:{attack:765,defense:980,hp:2882},
        stats:{
          accuracy:111.5,initiative:16.5,firstStrike:11.3,
          critChance:36,critDmg:58.3,execute:15.8,lifesteal:12.8,
          armorPen:19.7,stun:18,bleed:32.4,bleedDamage:0,
          evasion:14.3,doubleStrike:17.5,counter:10.5,
          healingReduction:28,damageReduction:29.7,
          critResist:43.4,stunResist:41.4,bleedResist:22.5,
          hpRegen:6.8
        }
      },
      boss:true,
      description:"Dokładny boss odtworzony z pełnego logu walki: 765 ATK · 980 DEF · 2882 HP. Wszystkie efektywne statystyki PvP pochodzą bezpośrednio z gry."
    });

    out.push({
      id:"boss-20-adrian-puchacki",
      name:"Adrian Puchacki · Lvl 17 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:17,
      attributes:{strength:45,endurance:53,agility:35,vitality:47,precision:47},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:772,combatDefense:993,combatHp:2931,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:17,
        defenseK:299,
        primary:{attack:772,defense:993,hp:2931},
        stats:{
          accuracy:112.5,initiative:17.1,firstStrike:11.8,
          critChance:37,critDmg:60.5,execute:17.1,lifesteal:14.1,
          armorPen:20.6,stun:18.8,bleed:33.4,bleedDamage:0,
          evasion:14.3,doubleStrike:17.5,counter:10.5,
          healingReduction:28,damageReduction:31.6,
          critResist:44.2,stunResist:44.2,bleedResist:23.5,
          hpRegen:7.1
        }
      },
      boss:true,
      description:"Dokładny boss potwierdzony w dwóch pełnych logach walki: 772 ATK · 993 DEF · 2931 HP. Wszystkie efektywne statystyki PvP pochodzą bezpośrednio z gry."
    });

    out.push({
      id:"boss-21-janusz-tracz",
      name:"Janusz Tracz · Lvl 18 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:18,
      attributes:{strength:47,endurance:41,agility:41,vitality:35,precision:49},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:776,combatDefense:825,combatHp:2409,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:18,
        defenseK:272,
        primary:{attack:776,defense:825,hp:2409},
        stats:{
          accuracy:121.5,initiative:17.7,firstStrike:12.3,
          critChance:39.8,critDmg:62.7,execute:9.4,lifesteal:7.4,
          armorPen:21.5,stun:19.6,bleed:56.2,bleedDamage:40,
          evasion:16.4,doubleStrike:20.5,counter:12.3,
          healingReduction:50,damageReduction:19.9,
          critResist:21.4,stunResist:19.4,bleedResist:37.5,
          hpRegen:5.3
        }
      },
      boss:true,
      description:"Dokładny boss potwierdzony w dwóch pełnych logach walki: 776 ATK · 825 DEF · 2409 HP. Wszystkie efektywne statystyki PvP pochodzą bezpośrednio z gry."
    });
    out.push({
      id:"boss-28-ochroniarz-mirek-byk",
      name:"Ochroniarz Mirek „Byk” · Lvl 24 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:24,
      attributes:{strength:48,endurance:56,agility:38,vitality:52,precision:44},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:998,combatDefense:1354,combatHp:4863,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:24,
        defenseK:400,
        primary:{attack:998,defense:1354,hp:4863},
        stats:{
          accuracy:115,initiative:16.2,firstStrike:11,
          critChance:36.4,critDmg:60.8,execute:8.6,lifesteal:14.6,
          armorPen:21,stun:17.6,bleed:34.6,bleedDamage:0,
          evasion:15.3,doubleStrike:19,counter:11.4,
          healingReduction:50,damageReduction:31.7,
          critResist:38.4,stunResist:38.4,bleedResist:42,
          hpRegen:13.8
        }
      },
      boss:true,
      description:"Boss potwierdzony w pięciu pełnych walkach: 998 ATK · 1354 DEF · 4863 HP. Statystyki PvP pochodzą bezpośrednio z logów gry; model obrażeń jest eksperymentalny."
    });

    out.push({
      id:"boss-24-cinkciarz-wiesiek",
      name:"Cinkciarz Wiesiek · Lvl 26 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:26,
      attributes:{strength:46,endurance:44,agility:58,vitality:42,precision:54},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:1314,combatDefense:1219,combatHp:5399,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:26,
        defenseK:351,
        primary:{attack:1314,defense:1219,hp:5399},
        stats:{
          accuracy:126,initiative:19.2,firstStrike:20.5,
          critChance:53.4,critDmg:64.6,execute:10.1,lifesteal:8.1,
          armorPen:21.9,stun:21.6,bleed:42,bleedDamage:0,
          evasion:31.3,doubleStrike:37,counter:24.4,
          healingReduction:50,damageReduction:20.5,
          critResist:17.6,stunResist:17.6,bleedResist:21,
          hpRegen:6.3
        }
      },
      boss:true,
      description:"Dokładny boss potwierdzony w dwóch pełnych logach walki: 1314 ATK · 1219 DEF · 5399 HP. Wszystkie efektywne statystyki PvP pochodzą bezpośrednio z gry."
    });

    out.push({
      id:"boss-22-bimbrownik-kazik",
      name:"Bimbrownik Kazik · Lvl 27 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:27,
      attributes:{strength:49,endurance:46,agility:52,vitality:45,precision:56},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:1213,combatDefense:1285,combatHp:5714,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:27,
        defenseK:422,
        primary:{attack:1213,defense:1285,hp:5714},
        stats:{
          accuracy:127,initiative:19.8,firstStrike:14,
          critChance:46.6,critDmg:67.4,execute:13.4,lifesteal:8.4,
          armorPen:23.1,stun:26.4,bleed:50.5,bleedDamage:18,
          evasion:24.2,doubleStrike:26,counter:15.6,
          healingReduction:50,damageReduction:16,
          critResist:24.4,stunResist:18.4,bleedResist:30.5,
          hpRegen:6.8,critResistBypass:11.2,critBonusReduction:9
        }
      },
      boss:true,
      description:"Dokładny boss potwierdzony w dwóch pełnych walkach: 1213 ATK · 1285 DEF · 5714 HP. Wszystkie efektywne statystyki PvP pochodzą bezpośrednio z gry."
    });

    out.push({
      id:"boss-26-doktor-spirytus",
      name:"Doktor Spirytus · Lvl 28 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:28,
      attributes:{strength:52,endurance:48,agility:48,vitality:48,precision:58},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:1319,combatDefense:1407,combatHp:6278,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:28,
        defenseK:410,
        primary:{attack:1319,defense:1407,hp:6278},
        stats:{
          accuracy:128,initiative:20.4,firstStrike:14.5,
          critChance:46.4,critDmg:70.2,execute:14.7,lifesteal:8.7,
          armorPen:24.3,stun:28.2,bleed:52.6,bleedDamage:22,
          evasion:18.8,doubleStrike:24,counter:14.4,
          healingReduction:50,damageReduction:16.7,
          critResist:25.2,stunResist:19.2,bleedResist:34,
          hpRegen:7.2,critResistBypass:11.6,critBonusReduction:9.6
        }
      },
      boss:true,
      description:"Dokładny boss odtworzony z pełnej 19-turowej walki: 1319 ATK · 1407 DEF · 6278 HP. Wszystkie efektywne statystyki PvP i eskalacja pochodzą bezpośrednio z gry."
    });

    out.push({
      id:"boss-27-gwardzista-cesarza",
      name:"Gwardzista Cesarza · Lvl 29 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:29,
      attributes:{strength:51,endurance:49,agility:47,vitality:48,precision:55},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:1320,combatDefense:1460,combatHp:6787,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:29,
        defenseK:423,
        primary:{attack:1320,defense:1460,hp:6787},
        stats:{
          accuracy:128.5,initiative:19.5,firstStrike:13.8,
          critChance:51.6,critDmg:86.1,execute:15.3,lifesteal:14.3,
          armorPen:30.6,stun:22,bleed:40.4,bleedDamage:0,
          evasion:18.5,doubleStrike:23.5,counter:14.1,
          healingReduction:50,damageReduction:18.8,
          critResist:27.6,stunResist:27.6,bleedResist:32,
          hpRegen:12.2,critResistBypass:11,critBonusReduction:9.6
        }
      },
      boss:true,
      description:"Potwierdzony profil bojowy bossa. Symulacja korzysta z końcowych statystyk walki."
    });

    out.push({
      id:"boss-23-cesarz-meneli",
      name:"Cesarz Meneli · Lvl 30 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:30,
      attributes:{strength:50,endurance:50,agility:46,vitality:48,precision:52},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:1388,combatDefense:1589,combatHp:7513,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:30,
        defenseK:451,
        minimumDamage:150,
        primary:{attack:1388,defense:1589,hp:7513},
        stats:{
          accuracy:129,initiative:19.5,firstStrike:13.8,
          critChance:50.8,critDmg:86,execute:15.3,lifesteal:15.8,
          armorPen:30.8,stun:22,bleed:39.2,bleedDamage:0,
          evasion:18.1,doubleStrike:23,counter:13.8,
          healingReduction:50,damageReduction:19.9,
          critResist:30,stunResist:30,bleedResist:34,
          hpRegen:13.2,critResistBypass:11,critBonusReduction:9.6
        }
      },
      boss:true,
      description:"Potwierdzony profil bojowy bossa. Symulacja korzysta z końcowych statystyk walki."
    });

    out.push({
      id:"boss-31-komornik-wieslaw",
      name:"Komornik Wiesław · Lvl 31 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:31,
      attributes:{strength:50,endurance:50,agility:46,vitality:48,precision:52},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:1450,combatDefense:1653,combatHp:7894,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:31,
        defenseK:479,
        minimumDamage:158,
        primary:{attack:1450,defense:1653,hp:7894},
        stats:{
          accuracy:129,initiative:18.6,firstStrike:13,
          critChance:50.8,critDmg:86,execute:15.8,lifesteal:15.8,
          armorPen:30.8,stun:20.8,bleed:39.2,bleedDamage:0,
          evasion:18.1,doubleStrike:23,counter:13.8,
          healingReduction:50,damageReduction:19.9,
          critResist:30,stunResist:30,bleedResist:34,
          hpRegen:13.2,critResistBypass:10.4,critBonusReduction:9.6
        }
      },
      boss:true,
      description:"Potwierdzony profil bojowy bossa. Symulacja korzysta z końcowych statystyk walki."
    });

    out.push({
      id:"boss-32-prezes-wysypiska",
      name:"Prezes Wysypiska · Lvl 32 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:32,
      attributes:{strength:50,endurance:50,agility:46,vitality:48,precision:52},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:1532,combatDefense:1736,combatHp:8276,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:32,
        defenseK:493,
        minimumDamage:166,
        primary:{attack:1532,defense:1736,hp:8276},
        stats:{
          accuracy:129,initiative:18.6,firstStrike:13,
          critChance:50.8,critDmg:86,execute:15.8,lifesteal:15.8,
          armorPen:30.8,stun:20.8,bleed:39.2,bleedDamage:0,
          evasion:18.1,doubleStrike:23,counter:13.8,
          healingReduction:50,damageReduction:19.9,
          critResist:30,stunResist:30,bleedResist:34,
          hpRegen:13.2,critResistBypass:10.4,critBonusReduction:9.6
        }
      },
      boss:true,
      description:"Potwierdzony profil bojowy bossa. Symulacja korzysta z końcowych statystyk walki."
    });

    out.push({
      id:"boss-33-ojciec-chrzestny-melin",
      name:"Ojciec Chrzestny Melin · Lvl 33 · Boss",
      authorNick:"MenelWars · Bossowie",
      ownerNick:"",
      public:false,
      level:33,
      attributes:{strength:50,endurance:50,agility:46,vitality:48,precision:52},
      perks:{},
      profile:{
        attack:1,defense:1,baseHp:100,petHp:0,eqHp:0,
        combatAttack:1660,combatDefense:1819,combatHp:8732,
        provided:{attack:false,defense:false,baseHp:false,petHp:false,eqHp:false,combatAttack:true,combatDefense:true,combatHp:true},
        bonusesConfirmed:true
      },
      bonuses:[],
      exactCombat:{
        level:33,
        defenseK:510,
        minimumDamage:175,
        primary:{attack:1660,defense:1819,hp:8732},
        stats:{
          accuracy:129,initiative:18.6,firstStrike:13,
          critChance:50.8,critDmg:86,execute:15.8,lifesteal:15.8,
          armorPen:30.8,stun:20.8,bleed:39.2,bleedDamage:0,
          evasion:18.1,doubleStrike:23,counter:13.8,
          healingReduction:50,damageReduction:19.9,
          critResist:30,stunResist:30,bleedResist:34,
          hpRegen:13.2,critResistBypass:10.4,critBonusReduction:9.6
        }
      },
      boss:true,
      description:"Potwierdzony profil bojowy bossa. Symulacja korzysta z końcowych statystyk walki."
    });
    out.push({
      id:"boss-35-deweloper-bogdan",name:"Deweloper Bogdan „Beton” · Lvl 35 · Boss · profil szacowany",
      authorNick:"MenelWars · Bossowie",ownerNick:"",public:false,boss:true,level:35,
      attributes:{strength:50,endurance:50,agility:46,vitality:48,precision:52},
      perks:{},profile:{},bonuses:[],
      estimatedCombat:{
        level:35,defenseK:555,
        primary:{attack:1824,defense:1997,hp:9645},
        stats:{accuracy:129,initiative:18.6,firstStrike:13,
          critChance:50.8,critDmg:86,execute:15.8,lifesteal:15.8,
          armorPen:30.8,stun:20.8,bleed:39.2,bleedDamage:0,
          evasion:18.1,doubleStrike:23,counter:13.8,
          healingReduction:50,damageReduction:19.9,
          critResist:30,stunResist:30,bleedResist:34,
          hpRegen:13.2,critResistBypass:10.4,critBonusReduction:9.6}
      },
      description:"Profil szacowany na podstawie bazowych statystyk i modelu atrybutów NPC. HP potwierdzone; ATK, DEF, szanse, odporności i współczynnik obrony są przybliżeniem. Wynik służy do porównywania buildów, nie gwarantuje wyniku w grze."
    });
    out.push({
      id:"boss-37-hrabia-dzialek",name:"Hrabia Działek · Lvl 36 · Boss · profil szacowany",
      authorNick:"MenelWars · Bossowie",ownerNick:"",public:false,boss:true,level:36,
      attributes:{strength:50,endurance:50,agility:46,vitality:48,precision:52},
      perks:{},profile:{},bonuses:[],
      estimatedCombat:{
        level:36,defenseK:580,
        primary:{attack:1891,defense:2093,hp:10116},
        stats:{accuracy:129,initiative:18.6,firstStrike:13,
          critChance:50.8,critDmg:86,execute:15.8,lifesteal:15.8,
          armorPen:30.8,stun:20.8,bleed:39.2,bleedDamage:0,
          evasion:18.1,doubleStrike:23,counter:13.8,
          healingReduction:50,damageReduction:19.9,
          critResist:30,stunResist:30,bleedResist:34,
          hpRegen:13.2,critResistBypass:10.4,critBonusReduction:9.6}
      },
      description:"Profil szacowany na podstawie bazowych statystyk i modelu atrybutów NPC. HP potwierdzone; ATK, DEF, szanse, odporności i współczynnik obrony są przybliżeniem. Wynik służy do porównywania buildów, nie gwarantuje wyniku w grze."
    });
    out.push({
      id:"boss-39-krol-kaucji",name:"Król Kaucji · Lvl 37 · Boss · profil szacowany",
      authorNick:"MenelWars · Bossowie",ownerNick:"",public:false,boss:true,level:37,
      attributes:{strength:50,endurance:50,agility:46,vitality:48,precision:52},
      perks:{},profile:{},bonuses:[],
      estimatedCombat:{
        level:37,defenseK:600,
        primary:{attack:1935,defense:2193,hp:10611},
        stats:{accuracy:129,initiative:18.6,firstStrike:13,
          critChance:50.8,critDmg:86,execute:15.8,lifesteal:15.8,
          armorPen:30.8,stun:20.8,bleed:39.2,bleedDamage:0,
          evasion:18.1,doubleStrike:23,counter:13.8,
          healingReduction:50,damageReduction:19.9,
          critResist:30,stunResist:30,bleedResist:34,
          hpRegen:13.2,critResistBypass:10.4,critBonusReduction:9.6}
      },
      description:"Profil szacowany na podstawie bazowych statystyk i modelu atrybutów NPC. HP potwierdzone; ATK, DEF, szanse, odporności i współczynnik obrony są przybliżeniem. Wynik służy do porównywania buildów, nie gwarantuje wyniku w grze."
    });
    out.push({
      id:"boss-38-inspektor-sanepidu",name:"Inspektor Sanepidu · Lvl 38 · Boss · profil szacowany",
      authorNick:"MenelWars · Bossowie",ownerNick:"",public:false,boss:true,level:38,
      attributes:{strength:50,endurance:50,agility:46,vitality:48,precision:52},
      perks:{},profile:{},bonuses:[],
      estimatedCombat:{
        level:38,defenseK:650,
        primary:{attack:2097,defense:2299,hp:11129},
        stats:{accuracy:129,initiative:18.6,firstStrike:13,
          critChance:50.8,critDmg:86,execute:15.8,lifesteal:15.8,
          armorPen:30.8,stun:20.8,bleed:39.2,bleedDamage:0,
          evasion:18.1,doubleStrike:23,counter:13.8,
          healingReduction:50,damageReduction:19.9,
          critResist:30,stunResist:30,bleedResist:34,
          hpRegen:13.2,critResistBypass:10.4,critBonusReduction:9.6}
      },
      description:"Profil szacowany na podstawie bazowych statystyk i modelu atrybutów NPC. HP potwierdzone; ATK, DEF, szanse, odporności i współczynnik obrony są przybliżeniem. Wynik służy do porównywania buildów, nie gwarantuje wyniku w grze."
    });
    const bossCatalogue=["Menel Igor","Mietek magister","Żul Artur","Zdzichu złota rączka","Pijus Dawid","Młody lump Sławek","Cyber Piotrek","Marek „Amant”","Andrzej","Krzysztof Jarzyna","Geralt z Rumii","Damian Wąsik","Kamil Zdun","Nagła Śmierć","Pan Paweł","Mateusz Rowerzysta","Adrian Puchacki","Janusz Tracz","Silnoręki","Sułtan Meneli","Rzezimieszek Heniek","Baron Blokowiska","Portier Stefan","Ochroniarz Mirek „Byk”","Cwaniak Zenek","Cinkciarz Wiesiek","Bimbrownik Kazik","Doktor Spirytus","Gwardzista Cesarza","Cesarz Meneli","Komornik Wiesław","Prezes Wysypiska","Ojciec Chrzestny Melin","Burmistrz Ryszard „Układ”","Deweloper Bogdan „Beton”"];
    // Later bosses share the catalogue attribute template. Combat parameters
    // remain estimates; only level and battle HP are confirmed by reports.
    const lateBossTemplate=out.find(b=>b.id==="boss-38-inspektor-sanepidu");
    for(const late of [
      {id:"boss-36-deweloper-mirek",name:"Deweloper Mirek",level:39,attack:2158,defense:2502,hp:12124,defenseK:700},
      {id:"boss-40-minister-spraw-melin",name:"Minister Spraw Melin",level:40,attack:2252,defense:2525,hp:12245,defenseK:725}
    ]){
      out.push({
        id:late.id,name:`${late.name} · Lvl ${late.level} · Boss · profil szacowany`,
        authorNick:"MenelWars · Bossowie",ownerNick:"",public:false,boss:true,level:late.level,
        attributes:{...lateBossTemplate.attributes},perks:{},profile:{},bonuses:[],
        estimatedCombat:{level:late.level,defenseK:late.defenseK,
          primary:{attack:late.attack,defense:late.defense,hp:late.hp},
          stats:{...lateBossTemplate.estimatedCombat.stats}},
        description:"Profil szacowany na podstawie bazowych statystyk i modelu atrybutów NPC. Poziom i HP potwierdzone; ATK, DEF, szanse, odporności i współczynnik obrony są przybliżeniem. Wynik służy do porównywania buildów, nie gwarantuje wyniku w grze."
      });
    }
    bossCatalogue.push("Hrabia Działek","Król Kaucji","Inspektor Sanepidu","Deweloper Mirek","Minister Spraw Melin");
    const bossNameKey=name=>String(name).split(' · ')[0].replace(/[„”"]/g,'').toLocaleLowerCase('pl');
    const knownBosses=new Map(out.filter(x=>x.boss).map(x=>[bossNameKey(x.name),x]));
    const orderedBosses=bossCatalogue.map((name,index)=>{
      const known=knownBosses.get(bossNameKey(name));if(known)return known;
      const mayor=index===33,developer=index===34;
      return {id:'boss-catalog-'+(index+1),name:name+' · Boss · niepełne dane',authorNick:'MenelWars · Bossowie',ownerNick:'',public:false,boss:true,
        attributes:{},perks:{},profile:{},bonuses:[],
        simulationUnavailable:'pełne ATK, DEF i statystyki PvP bossa',
        observations:mayor?{level:34,maxHp:9188,rewardXp:170000,rewardGold:15}:developer?{rewardXp:175000,rewardGold:15}:{},
        description:mayor?'Poziom 34, 9188 HP. Brak pełnego profilu bojowego do symulacji.':developer?'Znany z listy bossów: 175 000 XP i 15 złotych monet. Brak raportu i pełnych statystyk do symulacji.':'Boss z przesłanej listy. Brak pełnego profilu bojowego do symulacji.'};
    });
    out.splice(0,out.length,...out.filter(x=>!x.boss),...orderedBosses);
    pvpGeneratedPresetsCache = out;
    return out;
  }

  function pvpSimulationSources() {
    const current = Object.assign({},buildState,{id:"current",name:"Aktualny edytor",level:buildRequiredLevel(),profile:buildProfileStats(buildState)});
    const all = [{key:"current",label:"✏️ Aktualny edytor",source:current,group:"current"}];
    buildMyItems.forEach(item=>all.push({key:`mine:${item.id}`,label:`🔒 ${item.name}`,source:item,group:"mine"}));
    buildPublicItems.forEach(item=>all.push({key:`public:${item.id}`,label:`🌍 ${item.name} · ${item.authorNick||"Anonim"}`,source:item,group:"public"}));
    buildPrivatePreviewItems.forEach(item=>all.push({key:`private-preview:${item.id}`,label:`🔐 ${item.name} · ${item.authorNick||item.ownerNick||"Anonim"} · prywatny`,source:item,group:"private-preview"}));
    pvpGeneratedPresets().forEach(item=>all.push({key:`preset:${item.id}`,label:`🤖 ${item.name}${item.simulationUnavailable?" · katalog":" · treningowy"}`,source:item,group:"preset"}));
    return all;
  }

  function pvpPopulateSelectors() {
    const left = el("pvp-sim-left"), right = el("pvp-sim-right");
    if (!left || !right) return;
    const sources = pvpSimulationSources();
    const leftSources = sources.filter(item=>item.group==="current" || item.group==="mine");
    const render = (select,items) => {
      const old = select.value;
      select.innerHTML = items.map(item=>`<option value="${escapeHtml(item.key)}">${escapeHtml(item.label)}</option>`).join("");
      if (items.some(x=>x.key===old)) select.value=old;
    };
    render(left,leftSources); render(right,sources);
    if (!left.value) left.value = leftSources.some(x=>x.key==="current") ? "current" : leftSources[0]?.key || "";
    if (!right.value || right.value===left.value) {
      const preferred = sources.find(x=>x.group==="preset") || sources.find(x=>x.group==="public");
      if (preferred) right.value=preferred.key;
    }
    pvpUpdateReadiness();
  }

  function pvpResolveSource(key) {
    return pvpSimulationSources().find(item=>item.key===key) || null;
  }

  const PVP_COMBAT_CONSUMABLES = [
    {id:"pvp-food-baton",name:"Baton proteinowy",bonuses:{attack:2,defense:2},label:"+2 ATK · +2 DEF"},
    {id:"pvp-food-jabol",name:"Jabol „Mocny”",bonuses:{attack:5,defense:5},label:"+5 ATK · +5 DEF"},
    {id:"pvp-food-kebab",name:"Kebab bardzo ostry",bonuses:{attack:10},label:"+10 ATK"},
    {id:"pvp-food-grochowka",name:"Grochówka „Czarnobylska Mgła”",bonuses:{defense:10},label:"+10 DEF"},
    {id:"pvp-boss-krokodyl",name:"Krokodyl",bonuses:{hp:60},label:"+60 maks. HP",bossOnly:true},
    {id:"pvp-boss-mocarz",name:"Mocarz",bonuses:{defense:80},label:"+80 DEF",bossOnly:true},
    {id:"pvp-boss-tajfun",name:"Tajfun",bonuses:{attack:20},label:"+20 ATK",bossOnly:true},
    {id:"pvp-boss-postrach",name:"Postrach rewirów",bonuses:{attack:30,defense:60,hp:200},label:"+30 ATK · +60 DEF · +200 maks. HP",bossOnly:true,gang:true}
  ];

  const BUILD_BREAKTHROUGHS = {
    second_liver:{name:"Druga wątroba",values:[2,3,4,5,6],effect:"Awaryjne leczenie poniżej 40% HP"},
    sure_thing:{name:"Pewniak",values:[10.8,15.1,19.4,23.8,28.1],effect:"Pierwszy zwykły cios jako osłabiony krytyk"},
    echo:{name:"Echo uderzenia",values:[4.3,5.9,7.6,9.7,13],effect:"Silniejszy pierwszy krytyk"},
    last_word:{name:"Ostatnie słowo",values:[0.68,0.83,1.05,1.35,1.8],effect:"Obrażenia z brakującego HP poniżej 25%"},
    crowbar:{name:"Łom",values:[2.2,3.6,5,7,9.7],effect:"Dwa trafienia częściowo przebijają obronę"},
    third_time:{name:"Trzeci raz",values:[10.8,16.2,21.6,27,32.4],effect:"Trzeci cios po podwójnym uderzeniu"},
    clinch:{name:"Klincz",values:[6.9,10.4,14.7,19.9,25.9],effect:"Osłabienie po ogłuszeniu lub jego odparciu"},
    scratch:{name:"Draśnięcie",values:[3.2,4.3,6.5,8.6,11.3],effect:"Część obrażeń po uniku wroga"},
    sidestep:{name:"Zejście z linii",values:[2.2,3,4.3,5.6,7.3],effect:"Silniejszy cios po własnym uniku"},
    thick_neck:{name:"Gruby kark",values:[7.6,13,18.4,23.8,30.2],effect:"Słabszy pierwszy krytyk wroga"},
    tooth_for_tooth:{name:"Ząb za ząb",values:[28.1,45.4,67,91.8,118.8],effect:"Silniejszy pierwszy kontratak"},
    hard_head:{name:"Twardy łeb",values:[3.2,5.4,7.6,10.8,14],effect:"Osłabienie pierwszego ciężkiego trafienia"},
    leech:{name:"Pijawka",values:[17.3,30.2,43.2,60.5,77.8],effect:"Jedno silniejsze leczenie LS przy niskim HP"},
    salt:{name:"Sól w ranę",values:[21.6,29.7,37.8,45.9,54],effect:"Osłabia trzy leczenia przeciwnika"},
    clotting:{name:"Krzepnięcie",values:[5.2,7.8,11.6,16.2,22.7],effect:"Słabsze pierwsze krwawienie"},
    concrete:{name:"Beton",values:[6.4,10.8,14,18.4,23.8],effect:"Odwet po odparciu ogłuszenia"}
  };

  function buildNormalizeBreakthroughs(value) {
    const rows=Array.isArray(value)?value:[];
    return [0,1,2].map(index=>{
      const row=rows[index]&&typeof rows[index]==="object"?rows[index]:{};
      const key=Object.prototype.hasOwnProperty.call(BUILD_BREAKTHROUGHS,String(row.key||""))?String(row.key):"";
      const tier=key?Math.max(1,Math.min(5,Math.floor(Number(row.tier)||1))):0;
      return {key,tier};
    });
  }

  function pvpIsBossSource(item) {
    return Boolean(item && item.group==="preset" && item.source && item.source.boss===true);
  }

  function pvpUpdateBossConsumables() {
    const host=el("pvp-boss-consumables");
    if (!host) return;
    const rightItem=pvpResolveSource(el("pvp-sim-right")?.value||"");
    const enabled=pvpIsBossSource(rightItem);
    host.hidden=!enabled;
    PVP_COMBAT_CONSUMABLES.filter(item=>item.bossOnly).forEach(item=>{
      const input=el(item.id);
      if (input) input.disabled=!enabled;
    });
  }

  function pvpSelectedCombatConsumables(rightItem) {
    return PVP_COMBAT_CONSUMABLES.filter(item=>{
      if (item.bossOnly && !pvpIsBossSource(rightItem)) return false;
      return Boolean(el(item.id)?.checked);
    });
  }

  function pvpApplyCombatConsumables(source,consumables) {
    if (!consumables.length) return source;
    const profile=Object.assign({},source?.profile||{});
    const calculated=buildCalculateStats(source);
    const stats=calculated?.stats||{};
    const totals={attack:0,defense:0,hp:0};
    consumables.forEach(item=>{
      Object.entries(item.bonuses||{}).forEach(([stat,amount])=>{
        if (Object.hasOwn(totals,stat)) totals[stat]+=Number(amount)||0;
      });
    });
    // Kontrolowany pomiar: +17 ATK i +17 DEF z jedzenia zmieniło ekran
    // startowy o +19 ATK i +33 DEF. Płaskie efekty są więc dodawane przed
    // procentowymi premiami buildu, a nie bezpośrednio do końcowego wyniku.
    const scaledAttack=Math.round(totals.attack*(1+(Number(stats.attackPct)||0)/100));
    const scaledDefense=Math.round(totals.defense*(1+(Number(stats.defensePct)||0)/100));
    const scaledHp=Math.round(totals.hp*(1+(Number(stats.maxHpPct)||0)/100));
    profile.combatAttack=buildStatNumber(Number(profile.combatAttack)||0)+scaledAttack;
    profile.combatDefense=buildStatNumber(Number(profile.combatDefense)||0)+scaledDefense;
    profile.combatHp=buildStatNumber(Number(profile.combatHp)||0)+scaledHp;
    return Object.assign({},source,{profile});
  }

  function pvpCombatConsumablesResultHtml(rightItem,consumables) {
    const regular=consumables.filter(item=>!item.bossOnly);
    const boss=consumables.filter(item=>item.bossOnly && !item.gang);
    const gang=consumables.filter(item=>item.gang);
    const rows=[];
    if (regular.length) rows.push(`🍖 Aktywne efekty: ${regular.map(item=>`<b>${escapeHtml(item.name)}</b> ${escapeHtml(item.label)}`).join(" · ")}`);
    if (pvpIsBossSource(rightItem)) rows.push(`🧪 Dopalacze bossowe: ${boss.length?boss.map(item=>`<b>${escapeHtml(item.name)}</b> ${escapeHtml(item.label)}`).join(" · "):"brak"}`);
    if (pvpIsBossSource(rightItem)) rows.push(`🏴 Bonus gangu: ${gang.length?gang.map(item=>`<b>${escapeHtml(item.name)}</b> ${escapeHtml(item.label)}`).join(" · "):"brak"}`);
    return rows.length?`<div class="pvp-boss-consumables-result">${rows.join("<br>")}</div>`:"";
  }

  function pvpBreakthroughSummaryHtml(leftItem,rightItem) {
    const side=item=>{
      const rows=buildNormalizeBreakthroughs(item?.source?.profile?.breakthroughs).filter(row=>row.key);
      return rows.length
        ? rows.map(row=>`${escapeHtml(BUILD_BREAKTHROUGHS[row.key].name)} T${["I","II","III","IV","V"][row.tier-1]}`).join(" · ")
        : "brak";
    };
    return `<div class="pvp-boss-consumables-result">⚡ <b>${escapeHtml(leftItem.label)}</b>: ${side(leftItem)}<br>⚡ <b>${escapeHtml(rightItem.label)}</b>: ${side(rightItem)}</div>`;
  }

  function pvpEstimatedProfileNotice(...sources) {
    return sources.some(source=>source?.estimatedCombat)
      ? "⚠️ Profil bossa jest szacowany. HP potwierdzone; pozostałe parametry są przybliżone. Symulacja jest dostępna, ale jej wynik może odbiegać od gry."
      : "";
  }

  function pvpUpdateReadiness() {
    const host = el("pvp-sim-readiness");
    if (!host) return;
    const leftItem=pvpResolveSource(el("pvp-sim-left")?.value||"");
    const rightItem=pvpResolveSource(el("pvp-sim-right")?.value||"");
    if (!leftItem || !rightItem) { host.textContent="Wybierz dwa buildy."; return; }
    const leftReady=buildSimulationReadiness(leftItem.source);
    const rightReady=buildSimulationReadiness(rightItem.source);
    if (leftReady.ok && rightReady.ok) {
      host.textContent=pvpEstimatedProfileNotice(leftItem.source,rightItem.source) || "✅ Oba buildy mają komplet danych wymaganych do symulacji.";
      return;
    }
    const parts=[];
    if (!leftReady.ok) parts.push(`${leftItem.label}: ${leftReady.missing.join(", ")}`);
    if (!rightReady.ok) parts.push(`${rightItem.label}: ${rightReady.missing.join(", ")}`);
    host.textContent="⚠️ Brakuje: "+parts.join(" · ")+(rightItem.source.simulationUnavailable?". "+rightItem.source.description:"");
  }

  function pvpClamp(value,min,max) { return Math.max(min,Math.min(max,value)); }
  function pvpChance(percent) { return Math.random()*100 < pvpClamp(percent,0,100); }

  // Pseudo-random distribution (PRD): po serii nieudanych prób chwilowa
  // szansa rośnie, a po procu wraca do początku. Współczynnik dobieramy
  // numerycznie do bazowej statystyki. Meter przyspieszamy nieznacznie po
  // nieudanych próbach, aby średnie szanse częściej były odczuwalne w krótkiej walce.
  // To przybliżenie "proc meterów" opisanych w patch notes, nie kopia backendu.
  // Współczynnik startowy jest kalibrowany z tym samym wzrostem, którego używa
  // pvpProc(). Dzięki temu meter zmienia rozkład proców w czasie, ale nie
  // podnosi ukrycie długoterminowej szansy ze statystyk.
  const pvpPrdCoefficientCache = new Map();
  const PVP_PRD_GROWTH = 1.25;
  function pvpPrdCoefficient(percent) {
    const chance=pvpClamp(Number(percent)||0,0,100);
    const key=chance.toFixed(6);
    if (pvpPrdCoefficientCache.has(key)) return pvpPrdCoefficientCache.get(key);
    if (chance<=0) return 0;
    if (chance>=100) return 1;
    const target=chance/100;
    let low=0,high=1;
    for (let i=0;i<42;i++) {
      const middle=(low+high)/2;
      let survival=1,expectedAttempts=0;
      for (let attempt=1;attempt<=10000;attempt++) {
        expectedAttempts+=survival;
        survival*=1-Math.min(1,middle*(1+(attempt-1)*PVP_PRD_GROWTH));
        if (survival<1e-12) break;
      }
      const achieved=1/Math.max(1,expectedAttempts);
      if (achieved<target) low=middle;
      else high=middle;
    }
    pvpPrdCoefficientCache.set(key,high);
    return high;
  }

  function pvpProc(fighter,key,percent) {
    const chance=pvpClamp(Number(percent)||0,0,100);
    if (chance<=0) return false;
    if (chance>=100) { fighter.procMeters[key]=0; return true; }
    const failures=Math.max(0,Number(fighter.procMeters[key])||0);
    const momentaryChance=Math.min(100,100*pvpPrdCoefficient(chance)*(1+failures*PVP_PRD_GROWTH));
    const success=pvpChance(momentaryChance);
    fighter.procMeters[key]=success ? 0 : failures+1;
    return success;
  }

  function pvpResetProc(fighter,key) { fighter.procMeters[key]=0; }

  function pvpConditionalEffects(calculated,hpPct) {
    const out={attackPct:0,damageReduction:0,regenFlat:0};
    (calculated.extras?.conditional || []).forEach(text=>{
      const threshold=String(text).match(/HP\s*<\s*(\d+(?:[.,]\d+)?)%/i);
      if (!threshold || hpPct >= Number(threshold[1].replace(",","."))) return;
      const attack=String(text).match(/\+\s*(\d+(?:[.,]\d+)?)%\s*ataku/i);
      if (attack) out.attackPct += Number(attack[1].replace(",","."));
      const reduction=String(text).match(/-\s*(\d+(?:[.,]\d+)?)%\s*otrzymywanych obrażeń/i);
      if (reduction) out.damageReduction += Number(reduction[1].replace(",","."));
      const regen=String(text).match(/\+\s*(\d+(?:[.,]\d+)?)(?!\s*%)\s*regeneracji hp/i);
      if (regen) out.regenFlat += Number(regen[1].replace(",","."));
    });
    return out;
  }

  function pvpPrepareFighter(source,label) {
    const baseCalculated=buildCalculateStats(source);
    const combatProfile=source?.exactCombat || source?.estimatedCombat;
    const exact=combatProfile && typeof combatProfile === "object" ? combatProfile : null;
    const exactLevel=exact ? Math.max(1,Number(exact.level)||1) : null;
    const calculated=exact
      ? Object.assign({},baseCalculated,{
          stats:Object.assign(buildNewStatBag(),exact.stats||{}),
          extras:{conditional:[],dynamic:[],special:[]},
          characterLevel:exactLevel
        })
      : baseCalculated;
    const primary=exact
      ? {
          attack:buildStatNumber(exact.primary?.attack),
          defense:buildStatNumber(exact.primary?.defense),
          hp:buildStatNumber(exact.primary?.hp)
        }
      : buildFinalPrimaryStats(calculated);
    const breakthroughs=buildNormalizeBreakthroughs(source?.profile?.breakthroughs);
    const breakthroughMap={};
    breakthroughs.forEach(row=>{
      if (!row.key || !BUILD_BREAKTHROUGHS[row.key]) return;
      breakthroughMap[row.key]=BUILD_BREAKTHROUGHS[row.key].values[row.tier-1];
    });
    return {
      source,label,calculated,stats:calculated.stats,primary,
      combatLevel:exactLevel || Math.max(1,Number(calculated.characterLevel)||1),
      maxHp:Math.max(1,primary.hp),hp:Math.max(1,primary.hp),
      bleeding:null,stunned:false,stunUsed:false,firstAttack:true,
      armorBroken:false,sidestepReady:false,
      breakthroughs:breakthroughMap,
      breakthroughUsed:{},
      saltCharges:Number.isFinite(breakthroughMap.salt)?3:0,
      procMeters:{crit:0,double:0,counter:0,stun:0,bleed:0,bleedTickResist:0,evasion:0},
      metrics:{
        damage:0,crit:0,double:0,counter:0,bleed:0,bleedProc:0,stun:0,execute:0,evade:0,miss:0,hit:0,hitAttempts:0,lifesteal:0,regen:0,
        normalHitDamage:0,normalHitCount:0,critDamage:0,critHitCount:0,counterDamage:0,counterHitCount:0,
        critOpportunities:0,critChanceSum:0,doubleOpportunities:0,doubleChanceSum:0,
        counterOpportunities:0,counterChanceSum:0,bleedOpportunities:0,bleedChanceSum:0,
        stunOpportunities:0,stunChanceSum:0,executeChecks:0,
        eventTurns:{crit:[],double:[],counter:[],bleed:[],bleedProc:[],stun:[],execute:[]}
      }
    };
  }

  function pvpHeal(fighter,amount,enemy,metricKey) {
    const reduction=pvpClamp(Number(enemy.stats.healingReduction)||0,0,100);
    let requested=Number(amount||0);
    if (metricKey==="lifesteal" && !fighter.breakthroughUsed.leech && Number.isFinite(fighter.breakthroughs.leech) && 100*fighter.hp/fighter.maxHp<50) {
      requested*=1+fighter.breakthroughs.leech/100;
      fighter.breakthroughUsed.leech=true;
    }
    let heal=Math.max(0,Math.round(requested*(1-reduction/100)));
    if (heal>0 && enemy.saltCharges>0 && Number.isFinite(enemy.breakthroughs.salt)) {
      heal=Math.max(0,Math.round(heal*(1-enemy.breakthroughs.salt/100)));
      enemy.saltCharges--;
    }
    const actual=Math.max(0,Math.min(heal,fighter.maxHp-fighter.hp));
    fighter.hp += actual;
    if (actual && metricKey) fighter.metrics[metricKey]+=actual;
    return actual;
  }

  function pvpTryEmergencyHeal(fighter,enemy) {
    if (fighter.hp<=0 || fighter.breakthroughUsed.second_liver || !Number.isFinite(fighter.breakthroughs.second_liver)) return 0;
    if (100*fighter.hp/fighter.maxHp>=40) return 0;
    fighter.breakthroughUsed.second_liver=true;
    return pvpHeal(fighter,fighter.maxHp*fighter.breakthroughs.second_liver/100,enemy,"regen");
  }

  function pvpDamageFormula(attacker,defender,round,params,isCrit,isFirst,options={}) {
    const hpPct=100*attacker.hp/attacker.maxHp;
    const condA=pvpConditionalEffects(attacker.calculated,hpPct);
    const condD=pvpConditionalEffects(defender.calculated,100*defender.hp/defender.maxHp);
    const dynamicPct=(attacker.calculated.extras?.dynamic||[])
      .filter(x=>x.type==="attackPctPerTurn")
      // „Nabrany Rozpęd” jest przyznawany po ataku i działa na następny.
      // Pierwsze uderzenie nie otrzymuje więc jeszcze premii; od T2 jest
      // jedna warstwa +2% za każdy zakończony wcześniej atak/obrót.
      .reduce((sum,x)=>sum+(Number(x.amount)||0)*Math.max(0,round-1),0);
    // Dokładne ATK/DEF pochodzą z ekranu „Statystyki startowe w walce”.
    // Testy na tym samym poziomie i przeciwniku wykluczyły dokładanie do nich
    // osobnych warstw +0,5 ATK oraz +1,65 DEF za poziom profilu.
    // Zwykłe premie do ATK (w tym momentum) tworzą podstawową wartość ataku.
    // Premia warunkowa low HP jest osobnym, późniejszym etapem tego samego
    // efektu — nie sumujemy jej z normalnymi premiami procentowymi.
    // Dla samego progu gra sumuje premie ATK: Dojczu przy bazie ~700,
    // momentum +12% i low HP +8% zadawał minimum 126, czyli
    // 700 × (1 + 12% + 8%) × 15%, a nie 127 z osobnego mnożenia warstw.
    const attackForMinimum=attacker.primary.attack*(1+(dynamicPct+condA.attackPct)/100);
    const normalAttack=attacker.primary.attack*(1+dynamicPct/100)+5;
    const attack=normalAttack*(1+condA.attackPct/100);
    // Łom aktywuje się po pierwszym trafieniu. Od kolejnego trafienia
    // zwiększa przebicie pancerza o wartość przełamania aż do końca walki.
    const crowbarBonus=attacker.armorBroken && Number.isFinite(attacker.breakthroughs.crowbar)
      ? attacker.breakthroughs.crowbar
      : 0;
    const effectiveArmorPen=pvpClamp((Number(attacker.stats.armorPen)||0)+crowbarBonus,0,100);
    const effectiveDefense=Math.max(0,defender.primary.defense*(1-effectiveArmorPen/100));
    // K zależy od poziomu BRONIĄCEGO, nie atakującego. Pełny log xBuLax
    // kontra RoQ (obaj lvl 55) kalibruje zwykłe buildy graczy na całej tabeli:
    // 485 ATK, 21,75% przebicia, 1126 DEF i 53% DR daje 73 dmg do T12,
    // a następnie 74 / 76 / 77. Odtwarza to K ~= 256–257, czyli
    // 175 + 1,5 × (poziom - 1). Dokładne bossy mają własny defenseK.
    const defenderLevel=Math.max(1,Number(defender.combatLevel)||Number(defender.calculated?.characterLevel)||1);
    const loggedDefenseK=Number((defender.source?.exactCombat || defender.source?.estimatedCombat)?.defenseK);
    const defenseK=Number.isFinite(loggedDefenseK) && loggedDefenseK>0
      ? loggedDefenseK
      : 175+1.5*(defenderLevel-1);
    const defenseFactor=defenseK/(effectiveDefense+defenseK);
    // v6 daje dodatkową redukcję równą unikowi / 3,5. Jest to osobna warstwa,
    // a nie część limitowanej statystyki Redukcja obrażeń.
    const normalDamageReduction=pvpClamp(Number(defender.stats.damageReduction)||0,0,60);
    const evasionDamageReduction=pvpClamp((Number(defender.stats.evasion)||0)/3.5,0,100);
    const escalation=pvpEscalationForRound(round,attacker,defender);
    let damage=attack*defenseFactor*(1-normalDamageReduction/100);
    damage*=1-evasionDamageReduction/100;
    damage*=1-condD.damageReduction/100;
    damage*=escalation;
    if (isCrit) {
      // Osłabienie krytyków zmniejsza dodatkową część krytyka procentowo.
      // Log: 41,2% bonusu przeciw 10% osłabienia => 37,08% (mnożnik 1,3708).
      const critBonus=Math.max(0,(Number(attacker.stats.critDmg)||0)*(1-pvpClamp(Number(defender.stats.critBonusReduction)||0,0,100)/100));
      damage*=1+critBonus/100;
    }
    if (isFirst) damage*=1+(Number(attacker.stats.firstStrike)||0)/100;
    // Logi z kontrolowanych walk 361/418 ATK potwierdzają próg równy 15%
    // bieżącego ATK po momentum i bonusach low HP, ale przed eskalacją oraz
    // bez ukrytego +5. Kontra ma w grze osobny, niedawno obniżony próg, więc
    // nie stosujemy do niej tego minimum bez kolejnego pomiaru.
    const exactMinimumDamage=Number(defender.source?.exactCombat?.minimumDamage);
    const minimumDamage=options.applyMinimum===false
      ? 1
      : Math.max(
          1,
          Math.round(attackForMinimum*0.15),
          Number.isFinite(exactMinimumDamage) && exactMinimumDamage>0 ? Math.round(exactMinimumDamage) : 0
        );
    return Math.max(minimumDamage,Math.round(damage));
  }

  // Determinystyczna tabela kalibracyjna: pełne HP i bez First Strike.
  // Pokazuje osobno zwykły cios, krytyk i niekrytyczną kontrę dla tej samej
  // tury, zamiast mieszać je ze średnią ze wszystkich walk.
  function pvpNormalDamageByRound(leftSource,rightSource,params) {
    const left=pvpPrepareFighter(leftSource,"left");
    const right=pvpPrepareFighter(rightSource,"right");
    return Array.from({length:20},(_,index)=>{
      const round=index+1;
      const leftBaseDamage=pvpDamageFormula(left,right,round,params,false,false);
      const rightBaseDamage=pvpDamageFormula(right,left,round,params,false,false);
      const leftFirstDamage=pvpDamageFormula(left,right,round,params,false,round===1);
      const rightFirstDamage=pvpDamageFormula(right,left,round,params,false,round===1);
      return {
        round,
        leftBaseDamage,
        rightBaseDamage,
        leftDamage:leftFirstDamage,
        rightDamage:rightFirstDamage,
        leftFirstDamage,
        rightFirstDamage,
        leftBaseCritDamage:pvpDamageFormula(left,right,round,params,true,false),
        rightBaseCritDamage:pvpDamageFormula(right,left,round,params,true,false),
        leftCritDamage:pvpDamageFormula(left,right,round,params,true,round===1),
        rightCritDamage:pvpDamageFormula(right,left,round,params,true,round===1),
        leftCounterDamage:Math.max(1,Math.floor(pvpDamageFormula(left,right,round,params,false,false,{applyMinimum:false})*(Number(params.counterMult)||1))),
        rightCounterDamage:Math.max(1,Math.floor(pvpDamageFormula(right,left,round,params,false,false,{applyMinimum:false})*(Number(params.counterMult)||1)))
      };
    });
  }

  function pvpRenderNormalDamageByRound(rows,leftLabel,rightLabel) {
    const cell=(normal,crit,counter)=>`N ${normal} · K ${crit} · C ${counter}`;
    return `<details class="pvp-result-details pvp-round-damage-details"><summary>📏 Obrażenia według tur</summary><div class="pvp-result-details-body"><div class="pvp-round-legend">N = normalny · K = krytyk · C = niekrytyczna kontra. T1 uwzględnia płomyk i First Strike dla N/K.</div><div class="pvp-round-damage-list">${rows.map(row=>`<div class="pvp-round-damage-row"><b>T${row.round}</b><span><small>${escapeHtml(leftLabel)} → ${escapeHtml(rightLabel)}</small>${cell(row.leftDamage,row.leftCritDamage,row.leftCounterDamage)}</span><span><small>${escapeHtml(rightLabel)} → ${escapeHtml(leftLabel)}</small>${cell(row.rightDamage,row.rightCritDamage,row.rightCounterDamage)}</span></div>`).join("")}</div></div></details>`;
  }

  function pvpApplyBleedTick(victim,round) {
    if (!victim.bleeding) return {damage:0,killed:false};
    // Pełny log RoQ kontra Mateusz Rowerzysta potwierdził, że odporność jest
    // rozstrzygana wyłącznie przy nakładaniu statusu. Po udanym proc bleed
    // każdy kolejny tick wchodzi aż do końca walki bez ponownego testu.
    const source=victim.bleeding;
    const escalation=pvpEscalationForRound(round,source,victim);
    let damage=Math.max(1,Math.round(victim.maxHp*0.02*(1+(Number(source.stats.bleedDamage)||0)/100)*escalation));
    // Krzepnięcie osłabia wyłącznie pierwszy tick krwawienia otrzymany w walce.
    if (!victim.breakthroughUsed.clotting && Number.isFinite(victim.breakthroughs.clotting)) {
      damage=Math.max(1,Math.round(damage*(1-victim.breakthroughs.clotting/100)));
      victim.breakthroughUsed.clotting=true;
    }
    victim.hp=Math.max(0,victim.hp-damage);
    source.metrics.damage+=damage;
    return {damage,killed:victim.hp<=0};
  }

  // Pudło nie może dać crita, bleed ani stuna, ale jest nieudaną okazją dla
  // każdego z tych meterów. Nie losujemy ukrytego sukcesu, tylko jawnie
  // zapisujemy porażkę — dzięki temu następne trafienie ma wyższą szansę.
  function pvpFailProc(fighter,key,percent) {
    if (pvpClamp(Number(percent)||0,0,100)<=0) return;
    const failures=Math.max(0,Number(fighter.procMeters[key])||0);
    fighter.procMeters[key]=failures+1;
  }

  function pvpStrike(attacker,defender,round,params,options={}) {
    if (attacker.hp<=0 || defender.hp<=0) return {killed:false,cause:""};
    const allowExecute=options.allowExecute!==false;
    const allowCounter=options.allowCounter!==false;
    const isFirst=Boolean(attacker.firstAttack && options.consumeFirst!==false);
    if (options.consumeFirst!==false) attacker.firstAttack=false;

    const finalHit=pvpClamp((Number(attacker.stats.accuracy)||0)-(Number(defender.stats.evasion)||0),5,99);
    const effectiveCritResist=Math.max(0,(Number(defender.stats.critResist)||0)-(Number(attacker.stats.critResistBypass)||0));
    const critChance=Math.max(0,(Number(attacker.stats.critChance)||0)-effectiveCritResist);
    const bleedChance=Math.max(0,(Number(attacker.stats.bleed)||0)-(Number(defender.stats.bleedResist)||0));
    const stunChance=(Number(attacker.stats.stun)||0)*(1-pvpClamp(Number(defender.stats.stunResist)||0,0,100)/100);
    attacker.metrics.hitAttempts++;
    const evadeChance=100-finalHit;
    if (pvpProc(defender,"evasion",evadeChance)) {
      attacker.metrics.miss++;
      defender.metrics.evade++;
      // Zmisowany atak jest nieudaną okazją na efekty atakującego.
      attacker.metrics.critOpportunities++;
      attacker.metrics.critChanceSum+=pvpClamp(critChance,0,100);
      attacker.metrics.stunOpportunities++;
      attacker.metrics.stunChanceSum+=pvpClamp(stunChance,0,100);
      pvpFailProc(attacker,"crit",critChance);
      // Gdy ofiara już krwawi, kolejne próby nie mają skutku i nie są
      // okazjami do raportu ani kolejnymi porażkami metera bleed.
      if (!defender.bleeding) {
        attacker.metrics.bleedOpportunities++;
        attacker.metrics.bleedChanceSum+=pvpClamp(bleedChance,0,100);
        pvpFailProc(attacker,"bleed",bleedChance);
      }
      if (options.allowStun!==false && !attacker.stunUsed) pvpFailProc(attacker,"stun",stunChance);

      // Draśnięcie zadaje po uniku wskazaną część zwykłych obrażeń ciosu.
      // Nie może krytować, leczyć ani nakładać statusów.
      if (!attacker.breakthroughUsed.scratch && Number.isFinite(attacker.breakthroughs.scratch)) {
        attacker.breakthroughUsed.scratch=true;
        const scratchBase=pvpDamageFormula(attacker,defender,round,params,false,isFirst,{applyMinimum:!options.isCounter});
        const scratchDamage=Math.max(1,Math.round(scratchBase*attacker.breakthroughs.scratch/100));
        const actual=Math.min(defender.hp,scratchDamage);
        defender.hp-=actual;
        attacker.metrics.damage+=actual;
        pvpTryEmergencyHeal(defender,attacker);
        if (defender.hp<=0) return {killed:true,cause:"scratch",damage:actual};
      }

      // Po własnym uniku Zejście z linii wzmacnia następny trafiony cios.
      if (Number.isFinite(defender.breakthroughs.sidestep)) defender.sidestepReady=true;
      if (allowCounter) {
        const counterChance=pvpClamp(Number(defender.stats.counter)||0,0,100);
        defender.metrics.counterOpportunities++;
        defender.metrics.counterChanceSum+=counterChance;
        if (pvpProc(defender,"counter",counterChance)) {
          defender.metrics.counter++;
          defender.metrics.eventTurns.counter.push(round);
          const counterResult=pvpStrike(defender,attacker,round,params,{allowExecute:false,allowCounter:false,allowStun:false,consumeFirst:false,damageMultiplier:params.counterMult,isCounter:true});
          if (counterResult.killed) return {killed:true,cause:"counter"};
        }
      }
      return {killed:false,cause:"evade",damage:0};
    }

    attacker.metrics.hit++;
    // Execute jest zwykłym głównym atakiem, który po trafieniu zamienia się w
    // zabicie. Unik blokuje go; Double Strike przekazuje allowExecute=false.
    if (allowExecute) {
      attacker.metrics.executeChecks++;
      if (100*defender.hp/defender.maxHp < (Number(attacker.stats.execute)||0)) {
        defender.hp=0; attacker.metrics.execute++;
        attacker.metrics.eventTurns.execute.push(round);
        return {killed:true,cause:"execute",damage:0};
      }
    }
    attacker.metrics.critOpportunities++;
    attacker.metrics.critChanceSum+=pvpClamp(critChance,0,100);
    let crit=pvpProc(attacker,"crit",critChance);
    if (crit) {
      attacker.metrics.crit++;
      attacker.metrics.eventTurns.crit.push(round);
    }
    let normalDamage=pvpDamageFormula(attacker,defender,round,params,false,isFirst,{applyMinimum:!options.isCounter});
    let fullCritDamage=pvpDamageFormula(attacker,defender,round,params,true,isFirst,{applyMinimum:!options.isCounter});
    const sidestepBonus=attacker.sidestepReady && Number.isFinite(attacker.breakthroughs.sidestep)
      ? attacker.breakthroughs.sidestep
      : 0;
    if (sidestepBonus) attacker.sidestepReady=false;
    let damage=crit?fullCritDamage:normalDamage;
    let forcedCrit=false;

    // Pewniak: pierwszy trafiony, niekrytyczny zwykły cios dostaje wskazaną
    // część pełnej premii krytycznej. Nie działa na kontrę ani Double Strike.
    if (!crit && !options.isCounter && !options.isDoubleStrike &&
        !attacker.breakthroughUsed.sure_thing && Number.isFinite(attacker.breakthroughs.sure_thing)) {
      const critBonus=Math.max(0,fullCritDamage-normalDamage);
      damage+=Math.round(critBonus*attacker.breakthroughs.sure_thing/100);
      attacker.breakthroughUsed.sure_thing=true;
      forcedCrit=true;
      attacker.metrics.crit++;
      attacker.metrics.eventTurns.crit.push(round);
    }

    // Echo wzmacnia pierwszy naturalny krytyk. Gruby kark jednorazowo osłabia
    // dodatkową część pierwszego krytyka przeciwnika. Oba efekty są liczone
    // przed odjęciem HP, zgodnie z pojedynczym hp_update w logach gry.
    if ((crit || forcedCrit) && !attacker.breakthroughUsed.echo && Number.isFinite(attacker.breakthroughs.echo)) {
      damage+=Math.round(damage*attacker.breakthroughs.echo/100);
      attacker.breakthroughUsed.echo=true;
    }
    if ((crit || forcedCrit) && !defender.breakthroughUsed.thick_neck && Number.isFinite(defender.breakthroughs.thick_neck)) {
      const critBonus=Math.max(0,fullCritDamage-normalDamage);
      damage=Math.max(normalDamage,damage-Math.round(critBonus*defender.breakthroughs.thick_neck/100));
      defender.breakthroughUsed.thick_neck=true;
    }

    // Ostatnie słowo: przy celu poniżej 25% HP dodaje procent brakującego HP.
    if (!options.isCounter && !options.isDoubleStrike && defender.hp>0 &&
        100*defender.hp/defender.maxHp<25 && !attacker.breakthroughUsed.last_word &&
        Number.isFinite(attacker.breakthroughs.last_word)) {
      damage+=Math.round((defender.maxHp-defender.hp)*attacker.breakthroughs.last_word/100);
      attacker.breakthroughUsed.last_word=true;
    }

    // Log gry: 170 obrażeń zwykłego ciosu daje kontrę 127 (= floor(75%)).
    if (Number.isFinite(options.damageMultiplier)) {
      let multiplier=options.damageMultiplier;
      // Ząb za ząb wzmacnia tylko pierwszy skuteczny kontratak.
      if (options.isCounter && !attacker.breakthroughUsed.tooth_for_tooth &&
          Number.isFinite(attacker.breakthroughs.tooth_for_tooth)) {
        multiplier*=1+attacker.breakthroughs.tooth_for_tooth/100;
        attacker.breakthroughUsed.tooth_for_tooth=true;
      }
      damage=Math.max(1,Math.floor(damage*multiplier));
    }
    // Log RoQ–Żelazny, T15: cios 326, osobno Zejście +10,
    // wyssanie 49 HP od 326, a nie od sumy 336. Premię dokładamy po
    // rozstrzygnięciu zwykłego ciosu, bez wzmacniania Echo i Grubego karku.
    const baseActual=Math.min(defender.hp,damage);
    const sidestepDamage=Math.max(0,Math.round(damage*sidestepBonus/100));
    damage+=sidestepDamage;
    const actual=Math.min(defender.hp,damage);
    defender.hp-=actual;
    attacker.metrics.damage+=actual;
    if (options.isCounter) {
      attacker.metrics.counterDamage+=actual;
      attacker.metrics.counterHitCount++;
    } else if (crit || forcedCrit) {
      attacker.metrics.critDamage+=actual;
      attacker.metrics.critHitCount++;
    } else {
      attacker.metrics.normalHitDamage+=actual;
      attacker.metrics.normalHitCount++;
    }

    pvpTryEmergencyHeal(defender,attacker);
    if (actual>0 && Number(attacker.stats.lifesteal)>0) {
      // Pewniak leczy wyłącznie od zwykłej części ciosu, bez premii krytycznej
      // oraz Echo. Naturalny krytyk leczy od pełnych obrażeń podstawowego
      // ciosu; osobny dodatek Zejścia z linii nie daje wyssania.
      const lifestealBasis=forcedCrit?Math.min(baseActual,normalDamage):baseActual;
      pvpHeal(attacker,lifestealBasis*(Number(attacker.stats.lifesteal)||0)/100,defender,"lifesteal");
    }
    if (defender.hp<=0) return {killed:true,cause:options.damageMultiplier!=null?"counter":"damage",damage:actual};

    // Pierwsze trafienie aktywuje Łom; bonus obowiązuje od następnego ciosu.
    if (!attacker.armorBroken && Number.isFinite(attacker.breakthroughs.crowbar)) attacker.armorBroken=true;

    // Mistrz Krwawienia / applies_bleed: krytyk automatycznie nakłada bleed.
    // Po pierwszym skutecznym nałożeniu status trwa do końca walki, dlatego
    // nie losujemy ani nie raportujemy kolejnych, niewidocznych "proców".
    if (!defender.bleeding) {
      const autoBleed = crit && Number(attacker.stats.appliesBleed) > 0;
      attacker.metrics.bleedOpportunities++;
      attacker.metrics.bleedChanceSum+=autoBleed?100:pvpClamp(bleedChance,0,100);
      const bleedProc=autoBleed || pvpProc(attacker,"bleed",bleedChance);
      if (autoBleed) pvpResetProc(attacker,"bleed");
      if (bleedProc) {
        attacker.metrics.bleedProc++;
        attacker.metrics.eventTurns.bleedProc.push(round);
        attacker.metrics.bleed++;
        attacker.metrics.eventTurns.bleed.push(round);
        defender.bleeding=attacker;
      }
    }
    if (options.allowStun!==false && !attacker.stunUsed) {
      if (options.allowStun!==false && !attacker.stunUsed) {
        attacker.metrics.stunOpportunities++;
        attacker.metrics.stunChanceSum+=pvpClamp(stunChance,0,100);
      }
      if (pvpProc(attacker,"stun",stunChance)) {
        defender.stunned=true;
        attacker.stunUsed=true;
        attacker.metrics.stun++;
        attacker.metrics.eventTurns.stun.push(round);
      }
    }
    return {killed:false,cause:(crit||forcedCrit)?"crit":"hit",damage:actual};
  }

  function pvpActivity(actor,enemy,round,params) {
    const bleedTick=pvpApplyBleedTick(actor,round);
    if (bleedTick.killed) return {winner:enemy,cause:"bleed"};

    if (actor.stunned) {
      actor.stunned=false;
      // Ogłuszenie odbiera atak, nie regenerację przypisaną do tej tury.
      return null;
    }
    const main=pvpStrike(actor,enemy,round,params,{allowExecute:true,allowCounter:true,allowStun:true,consumeFirst:true});
    if (enemy.hp<=0) return {winner:actor,cause:main.cause||"damage"};
    // Kontratak jest rozstrzygany wewnątrz pvpStrike(). Jeśli zabił aktywnego
    // gracza, nie wolno pozwolić mu wykonać double strike ani przejść do
    // kolejnych tur z HP=0.
    if (actor.hp<=0) return {winner:enemy,cause:main.cause||"counter"};

    // Udany unik kończy sekwencję atakującego. Nie ma po nim Double Strike.
    // Pudło pozostaje jednak nieudaną okazją dla metera Double Strike, więc
    // następny trafiony główny atak może mieć wyższą chwilową szansę.
    if (main.cause==="evade") {
      const missedDoubleChance=pvpClamp(Number(actor.stats.doubleStrike)||0,0,100);
      actor.metrics.doubleOpportunities++;
      actor.metrics.doubleChanceSum+=missedDoubleChance;
      pvpFailProc(actor,"double",missedDoubleChance);
      return null;
    }

    const doubleChance=pvpClamp(Number(actor.stats.doubleStrike)||0,0,100);
    actor.metrics.doubleOpportunities++;
    actor.metrics.doubleChanceSum+=doubleChance;
    if (pvpProc(actor,"double",doubleChance)) {
      actor.metrics.double++;
      actor.metrics.eventTurns.double.push(round);
      const second=pvpStrike(actor,enemy,round,params,{allowExecute:false,allowCounter:true,allowStun:false,consumeFirst:false,isDoubleStrike:true});
      if (enemy.hp<=0) return {winner:actor,cause:second.cause||"double"};
      if (actor.hp<=0) return {winner:enemy,cause:second.cause||"counter"};

      // Trzeci raz dla pewności: po trafionym Double Strike zadaje dodatkowe
      // obrażenia równe części obrażeń drugiego ciosu. Nie krytuje, nie leczy,
      // nie nakłada statusów i nie uruchamia egzekucji. Raz na walkę;
      // unik drugiego ciosu nie zużywa Przełamania.
      if (second.cause!=="evade" && !actor.breakthroughUsed.third_time && Number.isFinite(actor.breakthroughs.third_time)) {
        const secondDamage=second.damage||0;
        const thirdDamage=Math.max(0,Math.round(secondDamage*actor.breakthroughs.third_time/100));
        if (thirdDamage>0) {
          const actual=Math.min(enemy.hp,thirdDamage);
          enemy.hp-=actual;
          actor.metrics.damage+=actual;
          actor.breakthroughUsed.third_time=true;
          if (enemy.hp<=0) return {winner:actor,cause:"third_time"};
        }
      }
    }
    return null;
  }

  function pvpPickFirst(a,b,params) {
    const ia=Number(a.stats.initiative)||0, ib=Number(b.stats.initiative)||0;
    // Oficjalny przykład v6: remis = 50%, przewaga 5 pkt ≈ 73%.
    const chanceA=1/(1+Math.exp(-0.1989*(ia-ib)));
    return Math.random()<chanceA ? a : b;
  }

  function pvpApplyRoundRegen(fighter,enemy) {
    if (fighter.hp<=0 || enemy.hp<=0) return 0;
    const conditional=pvpConditionalEffects(fighter.calculated,100*fighter.hp/fighter.maxHp);
    const requested=(Number(fighter.stats.hpRegen)||0)+(Number(conditional.regenFlat)||0);
    const roundCap=Math.max(20,2*Math.max(1,Number(fighter.combatLevel)||1));
    return pvpHeal(fighter,Math.min(requested,roundCap),enemy,"regen");
  }

  function pvpOneBattle(sourceA,sourceB,params,defenderSide="B") {
    const a=pvpPrepareFighter(sourceA,"A"), b=pvpPrepareFighter(sourceB,"B");
    let cause="timeout_hp", rounds=20, winner=null;

    // Inicjatywa wyznacza pierwszy ruch; przy idealnym remisie losujemy raz
    // na całą walkę.
    const first=pvpPickFirst(a,b,params);
    const second=first===a?b:a;

    for (let round=1;round<=20;round++) {
      const r1=pvpActivity(first,second,round,params);
      if (r1) { winner=r1.winner;cause=r1.cause;rounds=round;break; }
      const r2=pvpActivity(second,first,round,params);
      if (r2) { winner=r2.winner;cause=r2.cause;rounds=round;break; }
      // W PvP v6 regeneracja następuje na końcu rundy, wyłącznie gdy obaj żyją.
      pvpApplyRoundRegen(first,second);
      pvpApplyRoundRegen(second,first);
    }

    // Techniczny limit rund nie tworzy remisu:
    // 1) wygrywa wyższy % pozostałego maksymalnego HP,
    // 2) przy dokładnie takim samym % HP wygrywa obrońca.
    if (!winner) {
      const pa=a.maxHp>0 ? a.hp/a.maxHp : 0;
      const pb=b.maxHp>0 ? b.hp/b.maxHp : 0;
      if (Math.abs(pa-pb)>1e-9) {
        winner=pa>pb?a:b;
        cause="timeout_hp";
      } else {
        winner=defenderSide==="A"?a:b;
        cause="timeout_defender";
      }
    }
    return {winner:winner===a?"A":"B",cause,rounds,a,b,timeout:cause==="timeout_hp"||cause==="timeout_defender"};
  }

  function pvpHpBucketIndex(percent) {
    const value=pvpClamp(Number(percent)||0,0,100);
    if (value<=0) return 0;
    if (value<=25) return 1;
    if (value<=50) return 2;
    if (value<=75) return 3;
    return 4;
  }

  function pvpAddCause(target,cause) {
    const key=String(cause||"inne");
    target[key]=(target[key]||0)+1;
  }

  async function pvpMonteCarlo(sourceA,sourceB,runs,params,defenderSide="B") {
    const eventKeys=["crit","double","counter","bleed","bleedProc","stun","execute"];
    const emptyEvents=()=>Object.fromEntries(eventKeys.map(key=>[key,0]));
    const agg={
      runs,winsA:0,winsB:0,ties:0,timeouts:0,rounds:[],
      endHpA:0,endHpB:0,damageA:0,damageB:0,
      hpBucketsA:[0,0,0,0,0],hpBucketsB:[0,0,0,0,0],
      eventsA:emptyEvents(),eventsB:emptyEvents(),
      eventFightsA:emptyEvents(),eventFightsB:emptyEvents(),
      utilityA:{evade:0,evadeFights:0,lifesteal:0,regen:0,hit:0,miss:0,hitAttempts:0},utilityB:{evade:0,evadeFights:0,lifesteal:0,regen:0,hit:0,miss:0,hitAttempts:0},
      detailA:{},detailB:{},eventTurnsA:Object.fromEntries(eventKeys.map(k=>[k,[]])),eventTurnsB:Object.fromEntries(eventKeys.map(k=>[k,[]])),
      causes:{},causesByWinner:{A:{},B:{},tie:{}}
    };
    for (let i=0;i<runs;i++) {
      // Każda iteracja Monte Carlo jest odrębną walką arenową. Meter nie
      // przechodzi między nimi i zaczyna od zera dla obu graczy.
      const result=pvpOneBattle(sourceA,sourceB,params,defenderSide);
      if (result.winner==="A") agg.winsA++;
      else if (result.winner==="B") agg.winsB++;
      else agg.ties++;
      if (result.timeout) agg.timeouts++;
      agg.rounds.push(result.rounds);

      const hpA=100*result.a.hp/result.a.maxHp;
      const hpB=100*result.b.hp/result.b.maxHp;
      agg.endHpA+=hpA;
      agg.endHpB+=hpB;
      agg.hpBucketsA[pvpHpBucketIndex(hpA)]++;
      agg.hpBucketsB[pvpHpBucketIndex(hpB)]++;
      agg.damageA+=result.a.metrics.damage;
      agg.damageB+=result.b.metrics.damage;
      agg.utilityA.evade+=Number(result.a.metrics.evade)||0; if ((Number(result.a.metrics.evade)||0)>0) agg.utilityA.evadeFights++;
      agg.utilityB.evade+=Number(result.b.metrics.evade)||0; if ((Number(result.b.metrics.evade)||0)>0) agg.utilityB.evadeFights++;
      agg.utilityA.hit+=Number(result.a.metrics.hit)||0; agg.utilityA.miss+=Number(result.a.metrics.miss)||0; agg.utilityA.hitAttempts+=Number(result.a.metrics.hitAttempts)||0;
      agg.utilityB.hit+=Number(result.b.metrics.hit)||0; agg.utilityB.miss+=Number(result.b.metrics.miss)||0; agg.utilityB.hitAttempts+=Number(result.b.metrics.hitAttempts)||0;
      agg.utilityA.lifesteal+=Number(result.a.metrics.lifesteal)||0; agg.utilityB.lifesteal+=Number(result.b.metrics.lifesteal)||0;
      agg.utilityA.regen+=Number(result.a.metrics.regen)||0; agg.utilityB.regen+=Number(result.b.metrics.regen)||0;

      eventKeys.forEach(key=>{
        const countA=Number(result.a.metrics[key])||0;
        const countB=Number(result.b.metrics[key])||0;
        agg.eventsA[key]+=countA;
        agg.eventsB[key]+=countB;
        if (countA>0) agg.eventFightsA[key]++;
        if (countB>0) agg.eventFightsB[key]++;
      });

      ["normalHitDamage","normalHitCount","critDamage","critHitCount","counterDamage","counterHitCount",
        "critOpportunities","critChanceSum","doubleOpportunities","doubleChanceSum","counterOpportunities","counterChanceSum",
        "bleedOpportunities","bleedChanceSum","stunOpportunities","stunChanceSum","executeChecks"].forEach(key=>{
          agg.detailA[key]=(agg.detailA[key]||0)+(Number(result.a.metrics[key])||0);
          agg.detailB[key]=(agg.detailB[key]||0)+(Number(result.b.metrics[key])||0);
        });
      eventKeys.forEach(key=>{
        agg.eventTurnsA[key].push(...(result.a.metrics.eventTurns[key]||[]));
        agg.eventTurnsB[key].push(...(result.b.metrics.eventTurns[key]||[]));
      });

      pvpAddCause(agg.causes,result.cause);
      pvpAddCause(agg.causesByWinner[result.winner]||agg.causesByWinner.tie,result.cause);
      if (i && i%100===0) await new Promise(resolve=>setTimeout(resolve,0));
    }

    agg.rounds.sort((a,b)=>a-b);
    agg.avgRounds=agg.rounds.reduce((a,b)=>a+b,0)/runs;
    const mid=Math.floor(agg.rounds.length/2);
    agg.medianRounds=agg.rounds.length%2
      ? (agg.rounds[mid]||0)
      : ((agg.rounds[mid-1]||0)+(agg.rounds[mid]||0))/2;
    return agg;
  }

  function pvpPct(n,d) { return d ? (100*n/d).toLocaleString("pl-PL",{maximumFractionDigits:1})+"%" : "0%"; }

  function pvpAvg(n,d,digits=1) {
    return d ? (Number(n)/Number(d)).toLocaleString("pl-PL",{maximumFractionDigits:digits}) : "—";
  }

  function pvpAvgTurn(turns) {
    if (!turns?.length) return "—";
    return (turns.reduce((a,b)=>a+b,0)/turns.length).toLocaleString("pl-PL",{maximumFractionDigits:1});
  }

  function pvpTurnBand(turns) {
    if (!turns?.length) return "nie wystąpiło";
    const sorted=[...turns].sort((a,b)=>a-b);
    const pick=q=>sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*q))];
    return `śr. tura ${pvpAvgTurn(sorted)} · połowa do T${pick(.5)} · 75% do T${pick(.75)}`;
  }

  function pvpMechanicRows(events,eventFights,detail,turns,runs) {
    const chance=(sum,opp)=>opp?pvpAvg(sum,opp,1)+"%":"—";
    const row=(icon,label,key,oppKey,chanceKey,extra="")=>{
      const count=Number(events[key]||0), opp=Number(detail[oppKey]||0);
      return `<div class="pvp-mechanic-row">
        <div class="pvp-mechanic-name">${icon} <b>${label}</b></div>
        <div><span>Szansa</span><b>${chance(detail[chanceKey]||0,opp)}</b></div>
        <div><span>Okazje</span><b>${pvpAvg(opp,runs,2)}/walkę</b></div>
        <div><span>Weszło</span><b>${pvpPct(eventFights[key]||0,runs)} walk · ${pvpAvg(count,runs,2)}/walkę</b></div>
        <div class="pvp-mechanic-turn"><span>Kiedy</span><b>${pvpTurnBand(turns[key])}</b></div>
        ${extra}
      </div>`;
    };
    return [
      row("💥","Krytyk","crit","critOpportunities","critChanceSum"),
      row("⚡","Double","double","doubleOpportunities","doubleChanceSum"),
      row("↩️","Kontratak","counter","counterOpportunities","counterChanceSum"),
      row("🩸","Proc krwawienia","bleedProc","bleedOpportunities","bleedChanceSum"),
      row("💫","Ogłuszenie","stun","stunOpportunities","stunChanceSum")
    ].join("");
  }

  function pvpDamageCard(label,detail,firstTurnDamage) {
    const baseMetric=(icon,name,base,first,firstLabel)=>`<div class="pvp-damage-metric"><span>${icon} ${name} · T1</span><b>${Number.isFinite(base)?base+" dmg":"—"}</b><small>${firstLabel}: ${Number.isFinite(first)?first+" dmg":"—"}</small></div>`;
    return `<div class="pvp-fighter-report">
      <div class="pvp-fighter-report-title">${escapeHtml(label)}</div>
      <div class="pvp-damage-grid">
        ${baseMetric("👊","Cios baza",firstTurnDamage?.normal,firstTurnDamage?.first,"Pierwszy cios")}
        ${baseMetric("💥","Krytyk baza",firstTurnDamage?.crit,firstTurnDamage?.firstCrit,"Pierwszy krytyk")}
        ${baseMetric("↩️","Kontra baza",firstTurnDamage?.counter,firstTurnDamage?.counter,"Kontra bez First Strike")}
      </div>
    </div>`;
  }

  function pvpHpDistributionLine(buckets,runs) {
    const labels=["0%","1–25%","26–50%","51–75%","76–100%"];
    return labels.map((label,index)=>`<span><b>${label}</b>${pvpPct(buckets[index]||0,runs)}</span>`).join("");
  }

  function pvpWinFinishCard(label,causes,wins) {
    const total=Math.max(1,wins);
    const timeout=(causes.timeout_hp||0)+(causes.timeout_defender||0);
    const hpZero=Math.max(0,wins-timeout);
    const finishing=[
      ["☠️ Execute",causes.execute||0],
      ["↩️ Kontra",causes.counter||0],
      ["🩸 Krwawienie",causes.bleed||0],
      ["👊 Cios / obrażenia",(causes.damage||0)+(causes.crit||0)+(causes.double||0)]
    ].filter(([,v])=>v>0);
    return `<div class="pvp-win-card">
      <div class="pvp-fighter-report-title">${escapeHtml(label)} · ${Number(wins).toLocaleString("pl-PL")} zwycięstw</div>
      <div class="pvp-win-main">
        <div><span>❤️ HP przeciwnika spadło do 0</span><b>${hpZero.toLocaleString("pl-PL")} · ${pvpPct(hpZero,total)}</b></div>
        <div><span>⏱️ Limit rund / wyższy % HP</span><b>${timeout.toLocaleString("pl-PL")} · ${pvpPct(timeout,total)}</b></div>
      </div>
      ${finishing.length?`<div class="pvp-finisher"><span>Czym zakończono walkę przy HP = 0</span>${finishing.map(([k,v])=>`<b>${k}: ${v.toLocaleString("pl-PL")} · ${pvpPct(v,Math.max(1,hpZero))}</b>`).join("")}</div>`:""}
    </div>`;
  }

  function pvpInsightCards(label,events,eventFights,detail,turns,runs,utility,enemyUtility) {
    const card=(icon,name,value,sub)=>`<div class="pvp-insight-card"><span>${icon} ${name}</span><b>${value}</b>${sub?`<small>${sub}</small>`:""}</div>`;
    const healed=(utility.lifesteal||0)+(utility.regen||0);
    const hitAttempts=Number(utility.hitAttempts||0), hits=Number(utility.hit||0), misses=Number(utility.miss||0);
    const hitPct=hitAttempts?pvpPct(hits,hitAttempts):"—";
    const missPct=hitAttempts?pvpPct(misses,hitAttempts):"—";
    const targetedAttempts=Number(enemyUtility?.hitAttempts||0);
    const evades=Number(utility.evade||0);
    const proc=(key,oppKey)=>{
      const count=Number(events[key]||0), opp=Number(detail[oppKey]||0);
      return {
        pct:opp?pvpPct(count,opp):"—",
        sub:opp?`${count.toLocaleString("pl-PL")} / ${opp.toLocaleString("pl-PL")} okazji · ${pvpAvg(count,runs,2)}/walkę`:"brak okazji"
      };
    };
    const crit=proc("crit","critOpportunities");
    const dbl=proc("double","doubleOpportunities");
    const counter=proc("counter","counterOpportunities");
    const bleed=proc("bleedProc","bleedOpportunities");
    const stun=proc("stun","stunOpportunities");
    const evadePct=targetedAttempts?pvpPct(evades,targetedAttempts):"—";
    const items=[
      card("💥","Krytyk",`${crit.pct} trafień`,`${crit.sub}${turns.crit?.length?` · ${pvpTurnBand(turns.crit)}`:""}`),
      card("⚡","Podwójne uderzenie",`${dbl.pct} okazji`,`${dbl.sub}${turns.double?.length?` · ${pvpTurnBand(turns.double)}`:""}`),
      card("↩️","Kontratak",`${counter.pct} okazji`,`${counter.sub}${turns.counter?.length?` · ${pvpTurnBand(turns.counter)}`:""}`),
      card("💧","Unik",`${evadePct} ataków`,targetedAttempts?`${evades.toLocaleString("pl-PL")} / ${targetedAttempts.toLocaleString("pl-PL")} ciosów unikniętych · ${pvpAvg(evades,runs,2)}/walkę`:"brak ataków przeciwnika"),
      card("🩸","Proc krwawienia",`${bleed.pct} okazji`,`${bleed.sub}${turns.bleedProc?.length?` · ${pvpTurnBand(turns.bleedProc)}`:""}`),
      card("💫","Ogłuszenie",`${stun.pct} okazji`,`${stun.sub}${turns.stun?.length?` · ${pvpTurnBand(turns.stun)}`:""}`),
      card("💚","Odzyskane HP",`${Math.round(healed/Math.max(1,runs)).toLocaleString("pl-PL")} / walkę`,`lifesteal ${Math.round((utility.lifesteal||0)/Math.max(1,runs))} · regen ${Math.round((utility.regen||0)/Math.max(1,runs))}`),
      card("🎯","Trafienie / pudło",`${hitPct} / ${missPct}`,hitAttempts?`${hits.toLocaleString("pl-PL")} trafień · ${misses.toLocaleString("pl-PL")} pudeł · ${hitAttempts.toLocaleString("pl-PL")} prób`:"brak prób ataku")
    ];
    return `<div class="pvp-fighter-report"><div class="pvp-fighter-report-title">${escapeHtml(label)}</div><div class="pvp-insight-grid">${items.join("")}</div></div>`;
  }

  function pvpRenderAggregate(agg,leftLabel,rightLabel,title="Wynik symulacji",perRoundDamage=null) {
    const leftWin=pvpPct(agg.winsA,agg.runs), rightWin=pvpPct(agg.winsB,agg.runs);
    return `<section class="pvp-sim-result-card">
      <h4>${escapeHtml(title)}</h4>
      <div class="pvp-result-scorecards two-way">
        <div class="pvp-result-scorecard winner-a"><span>${escapeHtml(leftLabel)}</span><strong>${leftWin}</strong></div>
        <div class="pvp-result-scorecard"><span>${escapeHtml(rightLabel)}</span><strong>${rightWin}</strong></div>
      </div>
      <div class="pvp-sim-kpis">
        <span>Śr. rund <b>${agg.avgRounds.toLocaleString("pl-PL",{maximumFractionDigits:1})}</b></span>
        <span>Mediana <b>${agg.medianRounds.toLocaleString("pl-PL",{maximumFractionDigits:1})}</b></span>
        <span>Timeout <b>${pvpPct(agg.timeouts,agg.runs)}</b></span>
      </div>

      <details class="pvp-result-details" open>
        <summary>🏆 Jak kończyły się zwycięstwa</summary>
        <div class="pvp-result-details-body">${pvpWinFinishCard(leftLabel,agg.causesByWinner.A,agg.winsA)}${pvpWinFinishCard(rightLabel,agg.causesByWinner.B,agg.winsB)}</div>
      </details>

      <details class="pvp-result-details" open>
        <summary>🥊 Obrażenia Baza</summary>
        <div class="pvp-result-details-body">${pvpDamageCard(leftLabel,agg.detailA,perRoundDamage?.[0] ? {normal:perRoundDamage[0].leftBaseDamage,first:perRoundDamage[0].leftFirstDamage,crit:perRoundDamage[0].leftBaseCritDamage,firstCrit:perRoundDamage[0].leftCritDamage,counter:perRoundDamage[0].leftCounterDamage} : null)}${pvpDamageCard(rightLabel,agg.detailB,perRoundDamage?.[0] ? {normal:perRoundDamage[0].rightBaseDamage,first:perRoundDamage[0].rightFirstDamage,crit:perRoundDamage[0].rightBaseCritDamage,firstCrit:perRoundDamage[0].rightCritDamage,counter:perRoundDamage[0].rightCounterDamage} : null)}</div>
      </details>

      <details class="pvp-result-details" open>
        <summary>🔎 Najczęstsze zdarzenia</summary>
        <div class="pvp-result-details-body">${pvpInsightCards(leftLabel,agg.eventsA,agg.eventFightsA,agg.detailA,agg.eventTurnsA,agg.runs,agg.utilityA,agg.utilityB)}${pvpInsightCards(rightLabel,agg.eventsB,agg.eventFightsB,agg.detailB,agg.eventTurnsB,agg.runs,agg.utilityB,agg.utilityA)}</div>
      </details>
    </section>`;
  }

  async function pvpRunSimulation() {
    const button=el("pvp-sim-run"), host=el("pvp-sim-results"), readinessHost=el("pvp-sim-readiness");
    const leftItem=pvpResolveSource(el("pvp-sim-left")?.value||"");
    const rightItem=pvpResolveSource(el("pvp-sim-right")?.value||"");
    if (!leftItem || !rightItem) return;
    const lready=buildSimulationReadiness(leftItem.source), rready=buildSimulationReadiness(rightItem.source);
    if (!lready.ok || !rready.ok) { pvpUpdateReadiness(); return; }
    const params={
      // Potwierdzone przez logi gry: kontratak ma 75% zwykłych obrażeń;
      // nadal może krytować, co obsługuje pvpStrike().
      counterMult:0.75
    };
    const runs=[10,100,1000].includes(Number(el("pvp-sim-runs")?.value))?Number(el("pvp-sim-runs")?.value):1000;
    const mode=String(el("pvp-sim-mode")?.value||"both");
    const combatConsumables=pvpSelectedCombatConsumables(rightItem);
    const leftSource=pvpApplyCombatConsumables(leftItem.source,combatConsumables);
    button.disabled=true; if (readinessHost) readinessHost.textContent=`⏳ Symuluję ${runs.toLocaleString("pl-PL")} walk...`;
    try {
      // Jeden raport. Nie dublujemy już symulacji „atakuję / bronię”, bo
      // poza skrajnym remisem timeoutu nie mamy potwierdzonej różnicy stron.
      const agg=await pvpMonteCarlo(leftSource,rightItem.source,runs,params,"B");
      const perRoundDamage=pvpNormalDamageByRound(leftSource,rightItem.source,params);
      host.innerHTML=`${pvpEstimatedProfileNotice(leftSource,rightItem.source) ? `<p class="muted">${pvpEstimatedProfileNotice(leftSource,rightItem.source)}</p>` : ""}${pvpCombatConsumablesResultHtml(rightItem,combatConsumables)}${pvpBreakthroughSummaryHtml(leftItem,rightItem)}<details class="pvp-sim-assumptions"><summary>🧪 Założenia eksperymentalnego silnika v6</summary><div>Walka trwa maksymalnie 20 rund. Od T12 działa nowa późna eskalacja obrażeń. Inicjatywa daje losową przewagę (remis 50%, +5 około 73%), a nie pewny pierwszy ruch. Ogłuszenie jest redukowane proporcjonalnie przez odporność, może wejść raz na zawodnika i nie jest nakładane przez Double ani kontrę. Regeneracja odbywa się na końcu rundy, gdy obaj żyją, z limitem 2 × poziom postaci; lifesteal jest liczony osobno. Żywotność osłabia dodatkową część krytyka, Precyzja przebija odporność na kryt, a unik daje osobną redukcję równą Unik / 3,5. Silnik uwzględnia przełamania: Druga wątroba, Pewniak, Echo uderzenia, Ostatnie słowo, Łom, Trzeci raz, Draśnięcie, Zejście z linii, Gruby kark, Ząb za ząb, Pijawka, Sól w ranę i Krzepnięcie. Klincz, Twardy łeb oraz Beton pozostają zapisane przy buildzie, ale czekają na wystarczające logi do kalibracji.</div></details>${pvpRenderAggregate(agg,leftItem.label,rightItem.label,"Wynik symulacji",perRoundDamage)}${pvpRenderNormalDamageByRound(perRoundDamage,leftItem.label,rightItem.label)}`;
      const achievementIds=["pvp_simulation"];
      const ownNick=normalizedPlayerNick(cachedAccountNick());
      const fightsOtherPublic=rightItem.group==="public" && normalizedPlayerNick(rightItem.source.ownerNick || rightItem.source.authorNick)!==ownNick;
      if (fightsOtherPublic) {
        achievementIds.push("pvp_public_fight");
        if (runs===1000 && agg.winsA/runs>=0.8) achievementIds.push("pvp_public_win");
      }
      const fightsMirrorBolek=
        leftItem.group==="mine" &&
        normalizedPlayerNick(leftItem.source.name)===normalizedPlayerNick("Bolek Bimberek") &&
        rightItem.group==="preset" &&
        rightItem.source.id==="preset-30-offense" &&
        runs===1000;
      if (fightsMirrorBolek) achievementIds.push("easter_bolek_mirror");
      achievementTrack(achievementIds);
      // Przeciwnik AI jest zaliczany dopiero na wiarygodnej próbie 1 000 walk.
      // „Pokonaj” oznacza przewagę w symulacji, nie pojedynczy szczęśliwy rzut.
      if (rightItem.group==="preset" && runs===1000 && agg.winsA/runs>=0.8) {
        achievementTrackAiWin(rightItem.source.id,buildRequiredLevel(),runs,agg.winsA);
      }
      if (readinessHost) readinessHost.textContent=pvpEstimatedProfileNotice(leftSource,rightItem.source) || "✅ Symulacja zakończona. Wyniki są eksperymentalne, nie są prognozą 1:1 silnika gry.";
    } catch (err) {
      if (readinessHost) readinessHost.textContent="❌ "+(err&&err.message?err.message:"Błąd symulacji.");
    } finally { button.disabled=false; }
  }

  function setupPvpLab() {
    pvpPopulateSelectors();
    ["pvp-sim-left","pvp-sim-right"].forEach(id=>el(id)?.addEventListener("change",()=>{
      pvpUpdateReadiness();
      pvpUpdateBossConsumables();
    }));
    pvpUpdateBossConsumables();
    el("pvp-sim-run")?.addEventListener("click",pvpRunSimulation);

  }


  function setBuildTab(tab,options={}) {
    const wanted=["editor","sim","analysis","public","mine"].includes(tab)||(tab==="admin"&&cachedAccountStatus?.admin)?tab:"editor";
    buildActiveTab=wanted;

    const intro=el("build-editor-intro");
    const editor=el("build-editor");
    const publicSection=el("build-public-section");
    const mineSection=el("build-my-section");
    const simSection=el("pvp-simulator-section");
    const analysisSection=el("battle-analyzer-section");
    const adminSection=el("builds-admin-tools");

    if (intro) intro.hidden=wanted!=="editor";
    if (editor) editor.hidden=wanted!=="editor";
    if (publicSection) publicSection.hidden=wanted!=="public";
    if (mineSection) mineSection.hidden=wanted!=="mine";
    if (simSection) simSection.hidden=wanted!=="sim";
    if (analysisSection) analysisSection.hidden=wanted!=="analysis";
    if (wanted==="analysis") window.BattleAnalyzer?.open(cachedAccountStatus?.nick||"");
    if (adminSection) adminSection.hidden=wanted!=="admin";

    document.querySelectorAll("[data-build-tab]").forEach(button=>{
      button.classList.toggle("active",button.dataset.buildTab===wanted);
      button.setAttribute("aria-selected",button.dataset.buildTab===wanted?"true":"false");
    });

    if (wanted==="sim") {
      pvpPopulateSelectors();
      pvpUpdateReadiness();
    }
    if ((wanted==="public" || wanted==="mine") && !options.noScroll) {
      renderBuildLists();
    }
  }

  function setupBuildCreator() {
    if (!el("build-attributes")) return;

    document.querySelectorAll("[data-build-tab]").forEach(button=>{
      button.addEventListener("click",()=>setBuildTab(button.dataset.buildTab));
    });
    setBuildTab("editor",{noScroll:true});

    el("build-new")?.addEventListener("click",newBuild);
    el("build-game-import")?.addEventListener("click",buildImportOfficialString);
    el("build-game-copy")?.addEventListener("click",buildCopyOfficialString);
    setupBuildPublicFilters();
    el("build-bonus-import")?.addEventListener("click",buildImportBonuses);
    el("build-bonus-clear")?.addEventListener("click",buildClearBonuses);

    [
      "build-combat-attack",
      "build-combat-defense",
      "build-combat-hp"
    ].forEach(id => {
      el(id)?.addEventListener("input",()=>{
        buildReadProfileInputs();
        renderBuildStats();
      });
    });

    el("build-setup-build-save")?.addEventListener("click",()=>{
      if (el("build-game-string")) el("build-game-string").value=el("build-setup-build-input")?.value||"";
      buildImportOfficialString();
      const ok=buildPointsUsed()>0;
      if (el("build-setup-build-status")) el("build-setup-build-status").textContent=ok?"✅ Build wczytany.":(el("build-game-string-status")?.textContent||"Nie udało się wczytać buildu.");
      if (ok) el("build-setup-build-dialog")?.close();
    });
    el("build-setup-bonuses-save")?.addEventListener("click",()=>{
      if (el("build-bonus-text")) el("build-bonus-text").value=el("build-setup-bonuses-input")?.value||"";
      buildImportBonuses();
      const ok=Boolean(buildState.profile?.bonusesConfirmed);
      if (el("build-setup-bonuses-status")) el("build-setup-bonuses-status").textContent=ok?"✅ Bonusy wczytane.":(el("build-bonus-status")?.textContent||"Nie udało się wczytać bonusów.");
      if (ok) el("build-setup-bonuses-dialog")?.close();
    });
    el("build-setup-combat-save")?.addEventListener("click",()=>{
      const copy=(target,source)=>{if(el(target)) el(target).value=el(source)?.value||"";};
      copy("build-combat-attack","build-setup-combat-attack");
      copy("build-combat-defense","build-setup-combat-defense");
      copy("build-combat-hp","build-setup-combat-hp");
      buildReadProfileInputs();
      renderBuildStats();
      const profile=buildProfileStats(buildState);
      const ok=Boolean(profile.provided?.combatAttack&&profile.provided?.combatDefense&&profile.provided?.combatHp);
      if (el("build-setup-combat-status")) el("build-setup-combat-status").textContent=ok?"✅ Statystyki zapisane.":"Podaj poprawne ATK, DEF i HP.";
      if (ok) el("build-setup-combat-dialog")?.close();
    });
    document.querySelectorAll("[data-build-setup-close]").forEach(button=>button.addEventListener("click",()=>button.closest("dialog")?.close()));

    el("build-combat-stats-help")?.addEventListener("click",()=>{
      el("build-combat-stats-tutorial")?.showModal();
    });
    el("build-combat-stats-tutorial-close")?.addEventListener("click",()=>{
      el("build-combat-stats-tutorial")?.close();
    });

    buildWriteProfileInputs(buildState.profile);

    el("build-save-private")?.addEventListener("click",()=>saveBuild(false));
    el("build-share-public")?.addEventListener("click",()=>saveBuild(true));
    setupPvpLab();

    renderBuildEditor();
  }


  // ============================================================
  // NAWIGACJA MODUŁOWA
  // ============================================================

  let activeToolModule = "";

  function showToolView(viewId,moduleName) {
    window.ToolNavigation?.showView(viewId);
    document.querySelectorAll(".view").forEach(view=>{
      view.hidden = view.id !== viewId;
    });

    document.querySelectorAll("[data-module]").forEach(button=>{
      button.classList.toggle("active",button.dataset.module===moduleName);
    });

    const distilleryTabs=el("distillery-tabs");
    const gangTabs=el("gang-tabs");
    const transientView =
      viewId === "home-view" ||
      viewId === "module-loading-view";

    activeToolModule =
      transientView
        ? ""
        : String(moduleName || "");

    if (distilleryTabs) {
      distilleryTabs.hidden =
        moduleName !== "distillery" ||
        transientView;
    }

    if (gangTabs) {
      gangTabs.hidden =
        moduleName !== "gang" ||
        !playerAccountSessionToken() ||
        viewId === "gang-gate-view" ||
        viewId === "gang-menu-view" ||
        transientView;
    }

    document.querySelectorAll("[data-gang-menu-target]").forEach(button=>{
      // showToolView() jest wywoływane bardzo często. Bez strażnika każde
      // wejście do dowolnego widoku dokładało kolejny handler do tych samych
      // przycisków menu Gangu, więc po dłuższej sesji jedno kliknięcie mogło
      // uruchamiać tę samą nawigację wielokrotnie.
      if (button.dataset.gangMenuBound === "1") return;
      button.dataset.gangMenuBound = "1";

      button.addEventListener("click",async ()=>{
        if (button.disabled) {
          return;
        }

        if (!playerAccountSessionToken()) {
          await openGangLanding();
          return;
        }

        await openGangModule(
          button.dataset.gangMenuTarget,
          {forceRefresh:false}
        );
      });
    });

  document.querySelectorAll("[data-subtab]").forEach(button=>{
      button.classList.toggle("active",button.dataset.subtab===viewId);
    });
  }

  function validateGangSessionInBackground() {
    const now =
      Date.now();

    // Nie sprawdzaj sesji przy każdym kliknięciu.
    // Jedno sprawdzenie maksymalnie raz na 60 sekund.
    if (
      now -
      gangSessionValidationAt <
      60000
    ) {
      return;
    }

    gangSessionValidationAt =
      now;

    playerAccountStatus()
      .then(account => {
        if (account) return;

        // Jeśli sesja faktycznie wygasła / została cofnięta,
        // backend potwierdzi to w tle i dopiero wtedy wracamy do bramki.
        el("gang-tabs").hidden =
          true;

        showToolView(
          "gang-gate-view",
          "gang"
        );
      })
      .catch(() => {
        // Błąd sieci nie blokuje lokalnej nawigacji.
      });
  }


  let runtimeLoaderTimer = null;
  let runtimeLoaderFunnyTimer = null;
  let runtimeLoaderProgress = 0;
  let runtimeLoaderActive = false;

  function runtimeLoaderStart() {
    // v20.51 — globalny pasek u góry został usunięty.
  }

  async function runtimeLoaderFinish() {
    // v20.51 — loadery są teraz lokalne dla modułów / przycisków.
  }

  async function withRuntimeLoader(
    promiseFactory,
    text,
    funnyText
  ) {
    runtimeLoaderStart(
      text,
      funnyText
    );

    try {
      return await promiseFactory();
    } finally {
      await runtimeLoaderFinish();
    }
  }


  function adminLoaderTexts(kind){
    const sets={
      paymentsPreview:["🔍 Sprawdzam dane wpłat...",[
        "🧾 Księgowy porównuje cyferki po raz trzeci...",
        "🪙 Liczę drobniaki spod biurka...",
        "🥫 Raport zaplątał się między puszkami...",
        "🍺 Kalkulator prosi o chwilę przerwy..."
      ]],
      paymentsImport:["✅ Wprowadzam dane wpłat...",[
        "💰 Księgowy przelicza wszystko jeszcze raz...",
        "🧮 Kalkulator dostał zadyszki...",
        "🥫 Wkładam wpłaty do właściwych przegródek...",
        "🍺 Ostatnia kontrola i lecimy dalej..."
      ]],
      playerAdd:["➕ Dodaję gracza...",[
        "👤 Szukam wolnego miejsca przy stole...",
        "🪑 Dosuwam krzesło dla nowego gracza...",
        "🥫 Sprawdzam, czy starczy puszek na powitanie...",
        "🍺 Kadry właśnie znalazły długopis..."
      ]],
      playerDelete:["🗑️ Usuwam gracza...",[
        "📦 Pakuję jego rzeczy do kartonu...",
        "🧹 Sprzątam po nim sesje i uprawnienia...",
        "🥫 Sprawdzam, czy nie zostawił puszek w szafce...",
        "🍺 Kadry wykreślają ostatnią rubrykę..."
      ]],
      poll:["📊 Aktualizuję ankietę...",[
        ['🗳️ Liczę głosy, nawet te oddane po pijaku...','📋 Komisja sprawdza ostatnią kartkę...','🥫 Głosy schowały się między puszkami...','🍺 Ankieta zaraz odzyska pion...'],
        "📋 Ankieta szuka pieczątki...",
        "🥫 Głosy rozsypały się między puszkami...",
        "🍺 Komisja wyborcza robi krótką przerwę..."
      ]],
      announcement:["📢 Aktualizuję ogłoszenia...",[
        "📯 Goniec chyba zasnął po drodze...",
        "📌 Szukam pinezki do ważnego ogłoszenia...",
        "🥫 Ogłoszenie utknęło pod stertą puszek...",
        "🍺 Tablica ogłoszeń właśnie trzeźwieje..."
      ]],
      goal:["🎯 Aktualizuję cel gangu...",[
        "🎯 Cel się przesunął, już go łapię...",
        "📏 Mierzę postęp jeszcze raz...",
        ['🥫 Zbieram puszki na realizację celu...','🎯 Cel ucieka, ale już go doganiam...','📏 Mierzę postęp linijką z magazynu...','🍺 Motywacja jeszcze się ładuje...'],
        "🍺 Motywacja przyszła, ale trochę chwiejnym krokiem..."
      ]],
      reservation:["🧪 Aktualizuję rezerwacje...",[
        "🧪 Destylator przestawia karteczki na beczkach...",
        "🥫 Rezerwacja zgubiła się między puszkami...",
        "📋 Sprawdzam, kto zaklepał którą receptę...",
        "🍺 Laborant wraca za moment..."
      ]],
      company:["🏢 Aktualizuję Spółkę...",[
        ['💸 Księgowy zgubił kalkulator, już szukam...','🧮 Kalkulator chyba poszedł na przerwę...','🥫 Liczę fundusz na puszkach...','🍺 Zarząd obiecuje, że to już chwila...'],
        "🧾 Udziały układają się w równy stos...",
        "🥫 Fundusz liczy puszki po raz ostatni...",
        "🍺 Zarząd ma właśnie bardzo krótkie zebranie..."
      ]],
      salaryPlan:["💰 Zapisuję plan pensji...",[
        "🧾 Sprawdzam, czy wszystkie koperty się zgadzają...",
        "🍺 Księgowy przysięga, że tym razem dobrze policzył...",
        "🥫 Ostatnia pensja schowała się między puszkami...",
        "💸 Zamykam kasę przed wypłatą o trzeciej..."
      ]],
      sessions:["📱 Aktualizuję sesje gracza...",[
        "📱 Szukam telefonu, który jeszcze się nie wylogował...",
        "🔑 Zbieram porzucone klucze do sesji...",
        "🥫 Jedna sesja schowała się za puszką...",
        "🍺 Ostatnie urządzenie właśnie dostało wypowiedzenie..."
      ]]
    };

    const set=sets[kind]||[
      "⏳ Wykonuję operację...",
      [
        "🥫 Serwer szuka ostatniej puszki...",
        "🍺 Backend robi małą przerwę...",
        "🧹 Odkurzam dane...",
        "🥴 Jeszcze chwila..."
      ]
    ];

    runtimeLoaderStart(
      set[0],
      set[1]
    );
  }


  let gangMenuStatusInFlight = null;
  let gangMenuStatusCache = null;
  let gangMenuStatusCacheAt = 0;
  let gangMenuStatusCacheToken = "";

  function setGangOptionalButtonState(
    target,
    enabled,
    emptyText
  ) {
    const selectors = [
      `[data-gang-menu-target="${target}"]`,
      `[data-subtab="${target}"][data-group="gang"]`
    ];

    selectors.forEach(selector => {
      document
        .querySelectorAll(selector)
        .forEach(button => {
          button.disabled = !enabled;
          button.classList.toggle(
            "gang-option-empty",
            !enabled
          );

          if (
            button.matches("[data-gang-menu-target]")
          ) {
            const small =
              button.querySelector("small");

            if (small) {
              if (!small.dataset.defaultText) {
                small.dataset.defaultText =
                  small.textContent || "";
              }

              small.textContent =
                enabled
                  ? small.dataset.defaultText
                  : emptyText;
            }
          }

          button.title =
            enabled
              ? ""
              : emptyText;
        });
    });
  }


  function setGangOptionalButtonsChecking() {
    [
      ["polls-view","Sprawdzam, czy są ankiety..."],
      ["goals-view","Sprawdzam, czy jest aktywny cel..."],
      ["announcements-view","Sprawdzam, czy są ogłoszenia..."]
    ].forEach(([target,text]) => {
      setGangOptionalButtonState(
        target,
        Boolean(cachedAccountStatus?.admin),
        text
      );
    });
  }


  function applyGangMenuStatus(payload) {
    const admin=Boolean(cachedAccountStatus?.admin&&playerAccountSessionToken());
    const pollsCount =
      Math.max(
        0,
        Number(payload && payload.pollsCount) || 0
      );

    const announcementsCount =
      Math.max(
        0,
        Number(payload && payload.announcementsCount) || 0
      );

    const hasGoal =
      Boolean(payload && payload.hasGoal);

    setGangOptionalButtonState(
      "polls-view",
      admin || pollsCount > 0,
      "Brak ankiet."
    );

    setGangOptionalButtonState(
      "goals-view",
      admin || hasGoal,
      "Brak aktywnego celu."
    );

    setGangOptionalButtonState(
      "announcements-view",
      admin || announcementsCount > 0,
      "Brak ogłoszeń."
    );
  }


  async function loadGangMenuStatus(options={}) {
    const currentToken=playerAccountSessionToken();
    if (
      !options.force &&
      gangMenuStatusCache &&
      gangMenuStatusCacheToken===currentToken &&
      Date.now()-gangMenuStatusCacheAt<GANG_CONTENT_TTL_MS
    ) {
      applyGangMenuStatus(gangMenuStatusCache);
      return gangMenuStatusCache;
    }
    if (gangMenuStatusInFlight) {
      return gangMenuStatusInFlight;
    }

    const requestPromise = (async () => {
      const token =
        playerAccountSessionToken();
      const sessionEpoch = playerAccountSessionEpoch;

      if (!token) {
        return null;
      }

      try {
        const payload=await cloudflareApi("/gang/menu-status",{
          token:await cloudflareEnsureSession()
        });

        if (!playerAccountSessionIsCurrent(token,sessionEpoch)) {
          return null;
        }

        if (
          !payload ||
          !payload.ok
        ) {
          if (
            payload &&
            payload.authRequired
          ) {
            setPlayerAccountSessionToken("");
          }

          return null;
        }

        applyGangMenuStatus(payload);
        gangMenuStatusCache=payload;
        gangMenuStatusCacheAt=Date.now();
        gangMenuStatusCacheToken=token;
        return payload;

      } catch (err) {
        if (!playerAccountSessionIsCurrent(token,sessionEpoch)) {
          return null;
        }
        console.warn(
          "[MenelWars Tools] Status menu Gangu:",
          err
        );

        // Przy błędzie nie blokujemy funkcji na stałe.
        // Użytkownik może spróbować ponownie wejść do Gangu.
        return null;
      }
    })();

    gangMenuStatusInFlight = requestPromise;

    try {
      return await requestPromise;
    } finally {
      if (gangMenuStatusInFlight === requestPromise) {
        gangMenuStatusInFlight = null;
      }
    }
  }

  let gangEasterNavigationSequence = [];
  let gangEasterNavigationOpen = false;

  function gangTrackIndecisiveEasterEgg(target) {
    if (!gangEasterNavigationOpen) return;
    const expected=["company-view","payments-view","company-view","payments-view","company-view","payments-view"];
    if (target===expected[gangEasterNavigationSequence.length]) {
      gangEasterNavigationSequence.push(target);
      if (gangEasterNavigationSequence.length===expected.length) {
        gangEasterNavigationOpen=false;
        gangEasterNavigationSequence=[];
        achievementTrack(["easter_indecisive_president"]);
      }
      return;
    }
    gangEasterNavigationSequence=target==="company-view" ? [target] : [];
  }

  async function openGangLanding() {
    if (!playerAccountSessionToken()) {
      if (el("gang-tabs")) {
        el("gang-tabs").hidden = true;
      }

      showToolView(
        "gang-gate-view",
        "gang"
      );
      return;
    }

    if (el("gang-tabs")) {
      el("gang-tabs").hidden = true;
    }

    showToolView(
      "gang-menu-view",
      "gang"
    );

    setGangOptionalButtonsChecking();

    // Zapotrzebowanie pobieramy od razu po wejściu do Gangu, równolegle ze
    // statusem menu. Późniejsze otwarcie kafelka pokazuje gotowy cache.
    const demandPrefetch=loadGangDemandGlobal({force:false}).catch(()=>null);
    const gangMenuStatus=await loadGangMenuStatus();
    demandPrefetch.catch(()=>{});
    if (gangMenuStatus) {
      gangEasterNavigationSequence=[];
      gangEasterNavigationOpen=true;
      achievementTrack(["gang_login"]);
    }

    if (!playerAccountSessionToken()) {
      if (el("gang-tabs")) {
        el("gang-tabs").hidden = true;
      }

      showToolView(
        "gang-gate-view",
        "gang"
      );
    }
  }


  async function openGangModule(
    target="payments-view",
    options={}
  ) {
    if (!playerAccountSessionToken()) {
      el("gang-tabs").hidden = true;
      showToolView("gang-gate-view","gang");
      return;
    }

    const forceRefresh =
      Boolean(options.forceRefresh);

    const isPaymentsOrCompany =
      target === "payments-view" ||
      target === "company-view";

    // Obie zakładki korzystają z jednego payloadu, ale sama nawigacja nie
    // może czekać na sieć. Dzięki temu przycisk zawsze reaguje, a ewentualny
    // błąd pobrania jest widoczny również wewnątrz Spółki.
    if (isPaymentsOrCompany) {
      el("gang-tabs").hidden = false;
      showToolView(target,"gang");
      gangTrackIndecisiveEasterEgg(target);

      if (latestGangPayload) {
        renderGangPayload(latestGangPayload);
      } else if (target === "company-view") {
        const companyBox = el("company-summary");
        if (companyBox) companyBox.innerHTML = `<div class="muted">Pobieranie danych spółki...</div>`;
      }

      await loadPayments({background:true,force:forceRefresh});
      if (latestGangPayload) renderGangPayload(latestGangPayload);
      if(cachedAccountStatus?.admin)loadAdminPaymentsStatus().catch(()=>{});
      validateGangSessionInBackground();
      return;
    }

    // Zapotrzebowanie jest prostą listą. Otwieramy ją natychmiast, a odczyt
    // serwera działa w tle — awaria nie może zatrzymać całej zakładki Gangu.
    if (target === "demand-view") {
      el("gang-tabs").hidden = false;
      showToolView("demand-view","gang");
      gangTrackIndecisiveEasterEgg(target);
      const list=el("gang-demand-list");
      if (!gangDemandCacheGlobal && list) {
        // Nie zostawiamy niekończącego się loadera. Odczyt w tle nadpisze
        // ten stan prawdziwą listą lub czytelnym błędem.
        renderGangDemandGlobal({entries:[]});
      }
      loadGangDemandGlobal({force:false}).catch(()=>{});
      validateGangSessionInBackground();
      return;
    }

    if (target === "league-view") {
      el("gang-tabs").hidden = false;
      showToolView("league-view","gang");
      await window.LeagueView?.open(async (path,options={})=>cloudflareApi(path,{...options,token:await cloudflareEnsureSession()}));
      return;
    }

    if (target === "special-operations-view") {
      el("gang-tabs").hidden = false;
      showToolView("special-operations-view","gang");
      gangTrackIndecisiveEasterEgg(target);
      loadSpecialOperationsGlobal({force:forceRefresh}).catch(()=>{});
      validateGangSessionInBackground();
      return;
    }

    // v20.71:
    // Wpłaty i Spółka są renderowane z tego samego payloadu.
    // Jeśli został już pobrany w tej sesji, samo przełączenie zakładki
    // nie wykonuje kolejnego requestu ani nie pokazuje ekranu ładowania.
    if (
      isPaymentsOrCompany &&
      latestGangPayload
    ) {
      el("gang-tabs").hidden = false;

      renderGangPayload(
        latestGangPayload
      );

      showToolView(
        target,
        "gang"
      );
      gangTrackIndecisiveEasterEgg(target);

      const payloadAge =
        Date.now() - latestGangPayloadAt;

      // v20.72 — stale-while-revalidate:
      // < 10 min: przełączanie bez requestu.
      // >= 10 min: stary widok pokazujemy od razu,
      // a świeże dane pobieramy po cichu w tle.
      if (
        forceRefresh ||
        !latestGangPayloadAt ||
        payloadAge >= GANG_PAYLOAD_TTL_MS
      ) {
        loadPayments({
          background:true,
          force:true
        }).catch(error => {
          console.warn(
            "Nie udało się odświeżyć payloadu Gangu w tle:",
            error
          );
        });
      }

      validateGangSessionInBackground();
      return;
    }

    const labels = {
      "payments-view":"💰 Ładowanie Wpłat...",
      "company-view":"🏢 Ładowanie Spółki...",
      "polls-view":"📊 Ładowanie Ankiet...",
      "goals-view":"🎯 Ładowanie Celów...",
      "announcements-view":"📢 Ładowanie Ogłoszeń...",
      "demand-view":"📦 Ładowanie zapotrzebowania...",
      "special-operations-view":"🎁 Ładowanie Operacji specjalnych..."
    };

    showModuleLoading(
      "gang",
      labels[target] || "👥 Ładowanie Gangu...",
      forceRefresh
        ? "Odświeżam dane tego modułu."
        : "Pobieram aktualne dane tego modułu."
    );

    const requests = [];

    if (isPaymentsOrCompany) {
      requests.push(
        loadPayments({
          background:true,
          force:forceRefresh
        })
      );
    }

    if (target === "polls-view") {
      requests.push(loadGangPolls());
    }

    if (target === "goals-view") {
      requests.push(loadGangGoal());
    }

    if (target === "announcements-view") {
      requests.push(loadGangAnnouncements());
    }

    if (target === "demand-view") {
      requests.push(loadGangDemandGlobal({force:forceRefresh}));
    }

    const gangLoadKey = isPaymentsOrCompany ? "payments-company" : target;

    if (!moduleOpenInFlight.gang[gangLoadKey]) {
      moduleOpenInFlight.gang[gangLoadKey] =
        Promise.allSettled(requests);
    }

    try {
      await moduleOpenInFlight.gang[gangLoadKey];
    } finally {
      moduleOpenInFlight.gang[gangLoadKey] = null;
    }

    if (!playerAccountSessionToken()) {
      el("gang-tabs").hidden = true;
      showToolView("gang-gate-view","gang");
      return;
    }

    el("gang-tabs").hidden = false;
    showToolView(target,"gang");
    gangTrackIndecisiveEasterEgg(target);

    if (
      latestGangPayload &&
      isPaymentsOrCompany
    ) {
      renderGangPayload(
        latestGangPayload
      );
    }

    validateGangSessionInBackground();
  }

  async function openMarketModule(){
    if(!await ensureModuleAccess('market'))return;
    showToolView('market-view','market');
    await window.MarketView.open(async(path,options={})=>{
      const token=playerAccountSessionToken()?await cloudflareEnsureSession():'';
      return cloudflareApi(path,{...options,token});
    });
    const link=new URL(location.href);
    if(link.searchParams.has('marketWatch')){window.MarketView.pane('watch');link.searchParams.delete('marketWatch');history.replaceState(null,'',link.pathname+link.search+link.hash);}
  }
  document.querySelectorAll("[data-module]").forEach(button=>{
    button.addEventListener("click",async ()=>{
      const moduleName=button.dataset.module;
      if(moduleName==='market'){await openMarketModule();return;}

      if (moduleName === "distillery") {
        await openDistilleryModule(
          "optimizer-view",
          {forceRefresh:false}
        );
        return;
      }

      if (moduleName === "garden") {
        await openGardenModule();
        return;
      }

      if (moduleName === "gang") {
        await openGangLanding();
        return;
      }

      if (moduleName === "builds") {
        await openBuildModule();
        return;
      }

      if (moduleName === "map") {
        await openMapModule();
        return;
      }

      if (moduleName === "account") {
        showModuleLoading(
          "account",
          "👤 Ładowanie Konta...",
          "Pobieram aktualny stan konta i uprawnienia."
        );

        await renderAccountView({
          force:false
        });

        showToolView("account-view","account");
      }
    });
  });

  document.querySelectorAll("[data-subtab]").forEach(button=>{
    button.addEventListener("click",async ()=>{
      if (button.disabled) {
        return;
      }

      const viewId=button.dataset.subtab;
      const group=button.dataset.group;

      if (group === "gang") {
        await openGangModule(viewId,{forceRefresh:false});
        return;
      }

      await openDistilleryModule(viewId,{forceRefresh:false});
    });
  });

  el("gang-go-account")?.addEventListener("click",async ()=>{
    showModuleLoading(
      "account",
      "👤 Ładowanie Konta...",
      "Pobieram aktualny stan konta i uprawnienia."
    );

    await renderAccountView({
      force:false
    });

    showToolView("account-view","account");
  });

// ============================================================
  // START — tylko sprawdzenie konta
  // ============================================================

  async function preloadApplicationData() {
    let account = null;

    try {
      if (playerAccountSessionToken()) {
        const homeAccountState=el("home-account-state");
        if (homeAccountState) {
          homeAccountState.className="submit-info";
          homeAccountState.textContent="⏳ Weryfikuję zapisaną sesję w tle — możesz już korzystać z Toola.";
        }
        // Ekran startowy nie może czekać na dwie długie próby JSONP.
        // Weryfikacja biegnie dalej w tle, ale po 3 s pokazujemy uczciwy
        // komunikat zamiast pozostawić "Sprawdzam konto..." bez końca.
        const statusPromise=playerAccountStatus({force:true});
        const earlyResult=await Promise.race([
          statusPromise,
          new Promise(resolve=>setTimeout(()=>resolve("pending"),3000))
        ]);
        if (earlyResult === "pending") {
          const homeAccountState=el("home-account-state");
          if (homeAccountState) {
            homeAccountState.className="submit-info";
            homeAccountState.textContent="⏳ Weryfikuję sesję w tle — możesz już korzystać z Toola.";
          }
          statusPromise.then(result=>{
            updateHomeAccountState(result);
            if(result){void checkImportantAnnouncement();void checkDemandNotificationsGlobal();void checkActivityNotificationsGlobal();}
          }).catch(()=>updateHomeAccountState(null));
          return;
        }
        account=earlyResult;
      }
    } catch (err) {
      console.warn(
        "[MenelWars Tools] Sprawdzanie konta:",
        err
      );
    }

    updateHomeAccountState(account);
    if(account){void checkImportantAnnouncement();void checkDemandNotificationsGlobal();void checkActivityNotificationsGlobal();}
  }


// ============================================================
  // START
  // ============================================================

setupSubmissionForm();
setupRecipeBatchImport();
setupBuildCreator();
  setupGarden();
setupPayments();
setupGangDemand();
setupSpecialOperationsGlobal();
setupContextualAdminTools();
setupAdmin();
setupAdminAccordionLazyLoad();

showToolView("home-view", "");
if (el("admin-view")) el("admin-view").hidden = true;

preloadApplicationData();
fetchModuleAccessPolicy().catch(()=>{});


  // ============================================================
  // v21.00 — JEDEN WSPÓLNY TICKER + JEDEN REFRESH PO POWROCIE
  // ============================================================

  const APP_TICK_MS = 5 * 1000;
  const GARDEN_LIVE_REFRESH_MS = 60 * 1000;
  const DISTILLERY_LIVE_REFRESH_MS = 2 * 60 * 1000;
  const ADMIN_ACCOUNT_BADGE_REFRESH_MS = 2 * 60 * 1000;
  const ACTIVE_RETURN_REFRESH_MIN_MS = 30 * 1000;

  const appRefreshAt = {
    garden:0,
    distillery:0,
    account:0
  };

  let activeModuleReturnRefreshAt = 0;
  let activeModuleReturnRefreshInFlight = null;

  async function refreshAdminBadgeOnAccount() {
    if (
      activeToolModule !== "account" ||
      document.visibilityState !== "visible" ||
      !cachedAccountStatus ||
      !cachedAccountStatus.admin
    ) {
      return;
    }

    try {
      await loadAdminDashboardStatus();
    } catch (err) {
      console.warn(
        "[MenelWars Tools] Odświeżanie badge Admina:",
        err
      );
    }
  }

  async function refreshActiveDistilleryInBackground() {
    if (
      activeToolModule !== "distillery" ||
      document.visibilityState !== "visible" ||
      !distilleryDataLoaded ||
      !backendConfigured() ||
      approvedRecipesInFlight
    ) {
      return;
    }

    try {
      await fetchApprovedRecipes({force:false});
    } catch (err) {
      console.warn(
        "[MenelWars Tools] Odświeżanie Destylarni w tle:",
        err
      );
    }
  }

  function currentVisibleViewId() {
    const view = Array.from(document.querySelectorAll(".view"))
      .find(item => !item.hidden);
    return view ? view.id : "";
  }

  async function refreshActiveGangView() {
    if (activeToolModule !== "gang" || !playerAccountSessionToken()) return;

    const viewId = currentVisibleViewId();

    if (viewId === "payments-view" || viewId === "company-view") {
      await loadPayments({background:true,force:false});
      return;
    }

    if (viewId === "polls-view") {
      await loadGangPolls({force:false});
      return;
    }

    if (viewId === "goals-view") {
      await loadGangGoal();
      return;
    }

    if (viewId === "announcements-view") {
      await loadGangAnnouncements();
      return;
    }

    if (viewId === "demand-view") {
      await loadGangDemandGlobal({force:false});
      return;
    }

    if (viewId === "special-operations-view") {
      await loadSpecialOperationsGlobal({force:false});
      return;
    }

    if (viewId === "gang-menu-view") {
      await loadGangMenuStatus();
    }
  }

  async function refreshActiveModuleOnReturn() {
    if (document.visibilityState !== "visible") return;

    const now = Date.now();
    if (now - activeModuleReturnRefreshAt < ACTIVE_RETURN_REFRESH_MIN_MS) {
      return activeModuleReturnRefreshInFlight;
    }
    activeModuleReturnRefreshAt = now;

    if (activeModuleReturnRefreshInFlight) {
      return activeModuleReturnRefreshInFlight;
    }

    activeModuleReturnRefreshInFlight = (async () => {
      try {
        await fetchModuleAccessPolicy({force:false});

        if (activeToolModule === "garden") {
          appRefreshAt.garden = Date.now();
          await gardenLiveRefresh();
          gardenUpdateClock();
          gardenRenderPlots();
          return;
        }

        if (activeToolModule === "distillery") {
          appRefreshAt.distillery = Date.now();
          await refreshActiveDistilleryInBackground();
          return;
        }

        if (activeToolModule === "builds") {
          await fetchBuildLists(false);
          renderBuildLists();
          return;
        }

        if (activeToolModule === "gang") {
          await refreshActiveGangView();
          return;
        }

        if (activeToolModule === "account") {
          appRefreshAt.account = Date.now();
          if (!adminPanelIsOpen()) {
            await renderAccountView({force:false});
          }
          await refreshAdminBadgeOnAccount();
        }
      } catch (err) {
        console.warn("[MenelWars Tools] Odświeżenie po powrocie:",err);
      } finally {
        activeModuleReturnRefreshInFlight = null;
      }
    })();

    return activeModuleReturnRefreshInFlight;
  }

  async function globalApplicationTick() {
    if (document.visibilityState !== "visible") return;

    const now = Date.now();
    experimentalUiRefreshAttention();

    if (activeToolModule === "garden") {
      gardenUpdateClock();
      if (now - appRefreshAt.garden >= GARDEN_LIVE_REFRESH_MS) {
        appRefreshAt.garden = now;
        await gardenLiveRefresh();
        if (!gardenOwnExperimentForPlot(gardenSelectedPlot)) gardenRenderComboStatus();
      }
      return;
    }

    if (
      activeToolModule === "distillery" &&
      now - appRefreshAt.distillery >= DISTILLERY_LIVE_REFRESH_MS
    ) {
      appRefreshAt.distillery = now;
      await refreshActiveDistilleryInBackground();
      return;
    }

    if (
      activeToolModule === "account" &&
      now - appRefreshAt.account >= ADMIN_ACCOUNT_BADGE_REFRESH_MS
    ) {
      appRefreshAt.account = now;
      await refreshAdminBadgeOnAccount();
    }
  }

  setInterval(globalApplicationTick,APP_TICK_MS);

  document.addEventListener("visibilitychange",()=>{
    if (document.visibilityState === "visible") {
      refreshActiveModuleOnReturn();
    }
  });

  window.addEventListener("focus",()=>{
    refreshActiveModuleOnReturn();
  });


  // ============================================================
  // v20.96 — MOBILE: stabilny nagłówek podczas klawiatury ekranowej
  // ============================================================

  function mobileFormFocusTarget(target) {
    return Boolean(
      target &&
      target.matches &&
      target.matches('input, textarea, select, [contenteditable="true"]')
    );
  }

  function updateMobileFormFocusState() {
    const mobile = window.matchMedia('(max-width:700px)').matches;
    const focused = mobileFormFocusTarget(document.activeElement);
    document.body.classList.toggle('mobile-form-focus',mobile && focused);
  }

  document.addEventListener('focusin',event => {
    if (!mobileFormFocusTarget(event.target)) return;
    updateMobileFormFocusState();
  });

  document.addEventListener('focusout',() => {
    // Android potrafi przełączyć focus dopiero po schowaniu klawiatury,
    // dlatego sprawdzamy aktywny element w następnym kroku event loop.
    setTimeout(updateMobileFormFocusState,0);
  });

  window.addEventListener('resize',updateMobileFormFocusState);

  el("experimental-ui-enabled")?.addEventListener("change",event=>{
    if (!experimentalUiAllowed()) {
      event.currentTarget.checked=false;
      return;
    }
    localStorage.setItem(EXPERIMENTAL_UI_KEY,event.currentTarget.checked?"1":"0");
    experimentalUiApply();
  });

  function experimentalUiRerenderTestSurfaces() {
    experimentalUiRefreshAttention();
    if (gardenDataLoaded) gardenRenderPlots();
    if (distilleryDataLoaded) renderAll();
    if (latestGangPayload) renderGangPayload(latestGangPayload);
    if (gangDemandCacheGlobal) renderGangDemandGlobal(gangDemandCacheGlobal);
    buildRenderSetupSteps();
  }

  document.querySelectorAll("[data-experimental-ui-test]").forEach(input=>{
    input.addEventListener("change",()=>{
      if (!experimentalUiAllowed()) { input.checked=false; return; }
      const state=experimentalUiTestState();
      state[input.dataset.experimentalUiTest]=input.checked;
      if(input.dataset.experimentalUiTest==="paymentDebt")delete state.paymentDebtReportedAt;
      if(input.dataset.experimentalUiTest==="aiBlocked")delete state.aiBlockedReportedAt;
      localStorage.setItem(EXPERIMENTAL_UI_TEST_KEY,JSON.stringify(state));
      experimentalUiRerenderTestSurfaces();
    });
  });

  el("experimental-ui-test-reset")?.addEventListener("click",()=>{
    localStorage.removeItem(EXPERIMENTAL_UI_TEST_KEY);
    experimentalUiSyncTestControls();
    experimentalUiRerenderTestSurfaces();
  });

  experimentalUiApply(null);

  // ============================================================
  // INSTALACJA PWA
  // ============================================================

  let deferredPrompt = null;

  window.addEventListener(
    "beforeinstallprompt",
    e => {

      e.preventDefault();

      deferredPrompt = e;

      el("install-btn").hidden =
        false;
    }
  );

  el("install-btn")
    .addEventListener(
      "click",
      async () => {

        if (!deferredPrompt) {
          return;
        }

        deferredPrompt.prompt();

        await deferredPrompt.userChoice;

        deferredPrompt = null;

        el("install-btn").hidden =
          true;
      }
    );

  window.addEventListener(
    "appinstalled",
    () => {
      el("install-btn").hidden = true;
    }
  );


  // ============================================================
  // ONLINE / OFFLINE
  // ============================================================

  function onlineState() {

    el("net-state").textContent =
      navigator.onLine
        ? "online"
        : "offline";

    el("net-state").classList.toggle(
      "offline",
      !navigator.onLine
    );
  }

  addEventListener(
    "online",
    onlineState
  );

  addEventListener(
    "offline",
    onlineState
  );

  onlineState();


  // ============================================================
  // v21.00 — PWA: widoczna informacja o nowej wersji
  // ============================================================

  let pwaReloadingForUpdate = false;

  function showPwaUpdateBanner(registration) {
    if (!registration || !registration.waiting) return;
    if (document.querySelector(".pwa-update-banner")) return;

    const banner = document.createElement("div");
    banner.className = "pwa-update-banner";
    banner.setAttribute("role","status");
    banner.innerHTML = `
      <span>🆕 Dostępna jest nowa wersja MenelWars Tools.</span>
      <button type="button" class="primary-btn">Odśwież</button>
    `;

    banner.querySelector("button")?.addEventListener("click",async event=>{
      event.preventDefault();
      event.stopPropagation();
      const button=event.currentTarget;
      button.disabled=true;
      button.textContent="Odświeżam…";
      try { await registration.update(); } catch {}
      const waiting = registration.waiting;
      if (!waiting) {
        location.reload();
        return;
      }
      waiting.postMessage({type:"SKIP_WAITING"});
      // Safari/tryb PWA nie zawsze emituje controllerchange od razu.
      // Awaryjne przeładowanie nie pozwala pozostawić martwego przycisku.
      setTimeout(()=>location.reload(),2500);
    });

    document.body.appendChild(banner);
  }

  function handlePwaUpdateReady(registration) {
    if (!registration || !registration.waiting) return;
    const home=activeToolModule==="" && el("home-view") && !el("home-view").hidden;
    if (home) {
      registration.waiting.postMessage({type:"SKIP_WAITING"});
      return;
    }
    showPwaUpdateBanner(registration);
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("controllerchange",()=>{
      if (pwaReloadingForUpdate) return;
      pwaReloadingForUpdate = true;
      history.replaceState(null,"",location.pathname+location.search+location.hash);
      location.reload();
    });

    navigator.serviceWorker
      .register("./sw.js")
      .then(registration => {
        registration.update().catch(()=>{});

        if (registration.waiting) handlePwaUpdateReady(registration);

        registration.addEventListener("updatefound",()=>{
          const worker = registration.installing;
          if (!worker) return;

          worker.addEventListener("statechange",()=>{
            if (
              worker.state === "installed" &&
              navigator.serviceWorker.controller
            ) {
              handlePwaUpdateReady(registration);
            }
          });
        });
      })
      .catch(error => {
        console.warn("[MenelWars Tools] Service Worker:",error);
      });
  }

  // Links use only the existing, allow-listed module entry points. No route
  // exposes admin tools or bypasses server-side session checks.
  window.ToolNavigation=window.ToolRoutes.create({
    location,history,
    authorize:async route=>{
      const privateModule=route.module==='gang'||Boolean(route.module!=='account'&&route.module&&(await fetchModuleAccessPolicy({force:true}))?.[route.module]);
      return !privateModule||Boolean(await playerAccountStatus({force:true,strict:true}));
    },
    onLoginRequired:async()=>{
      await renderAccountView();showToolView('account-view','account');
      const status=el('account-status');if(status)status.textContent='Zaloguj się, aby otworzyć zakładkę z linku.';
    },
    onError:async error=>{
      await renderAccountView();showToolView('account-view','account');
      const status=el('account-status');if(status)status.textContent=error.message||'Nie udało się otworzyć zakładki.';
      console.warn('[MenelWars Tools] Link do zakładki:',error);
    },
    open:async route=>{
      if(route.view==='home-view'){showToolView('home-view','');return;}
      if(route.module==='gang'){if(route.view==='gang-menu-view')await openGangLanding();else await openGangModule(route.view);return;}
      if(route.module==='distillery'){await openDistilleryModule(route.view);return;}
      if(route.module==='garden'){await openGardenModule();return;}
      if(route.module==='market'){await openMarketModule();return;}
      if(route.module==='builds'){await openBuildModule();return;}
      if(route.module==='map'){await openMapModule();return;}
      await renderAccountView();showToolView('account-view','account');
    }
  });
  window.addEventListener('hashchange',()=>window.ToolNavigation.changed());
  window.addEventListener('popstate',()=>window.ToolNavigation.changed());
  el('copy-view-link')?.addEventListener('click',async event=>{
    const button=event.currentTarget;
    const url=new URL(location.href);url.search='';if(!url.hash)url.hash='start';
    try{await navigator.clipboard.writeText(url.href);button.textContent='Skopiowano ✓';}
    catch{window.prompt('Skopiuj link do zakładki:',url.href);}
    setTimeout(()=>{button.textContent='🔗 Kopiuj link';},2000);
  });
  Promise.resolve().then(()=>window.ToolNavigation.start());
})();
