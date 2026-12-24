const ANILIST = "https://graphql.anilist.co";
const KITSU = "https://kitsu.io/api/edge";
const supabaseClient = (window.supabase && window.SUPABASE_URL && window.SUPABASE_ANON_KEY && !window.SUPABASE_URL.includes("YOUR_PROJECT_REF") && !window.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE"))
  ? window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY) : null;
async function currentUser(){ if(!supabaseClient) return null; const {data:{user}} = await supabaseClient.auth.getUser(); return user || null; }
const state = {
  media: "ANIME",
  page: "discover",
  tags: loadJSON("af-tags", {}),
  titlePrefs: loadJSON("af-title-prefs", {}),
  filters: loadJSON("af-filters", {}),
  filterPrefs: loadJSON("af-filter-prefs", {}),
  list: loadJSON("af-list", []),
  listFilter: "all"
};
// Migrate legacy taste tags into the single Fine-tune your matches filter model.
Object.entries(state.tags || {}).forEach(([tag, pref]) => { if (state.filterPrefs[`tag:${tag}`] === undefined) state.filterPrefs[`tag:${tag}`] = Number(pref); });
state.tags = {};
localStorage.setItem("af-filter-prefs", JSON.stringify(state.filterPrefs));
const TAGS = {
  Genres: ["Action","Adventure","Comedy","Drama","Fantasy","Horror","Mystery","Psychological","Romance","Sci-Fi","Slice of Life","Sports","Supernatural","Thriller"],
  Themes: ["4-Koma","Adult Cast","Coming of Age","Cult","Cyberpunk","Survival","Time Travel","Isekai","Military","Music","Reincarnation","School","Space","Workplace"],
  Moods: ["Cozy","Dark","Emotional","Funny","Hopeful","Intense","Relaxing","Suspenseful"]
};
const SOURCES = [
  {name:"Anime News Network",url:"https://www.animenewsnetwork.com/newsroom/rss.xml",home:"https://www.animenewsnetwork.com/"},
  {name:"Anime Trending",url:"https://anitrendz.net/news/feed/",home:"https://anitrendz.com/"},
  {name:"Otaku USA",url:"https://otakuusamagazine.com/feed/",home:"https://otakuusamagazine.com/"}
];
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
function loadJSON(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); if(key==="af-list" && supabaseClient) syncAccount(); }
function escapeHTML(value = "") { return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function cleanTitle(item) { return item.title?.english || item.title?.romaji || item.title?.native || item.attributes?.canonicalTitle || "Untitled"; }
function imageOf(item) { return item.coverImage?.extraLarge || item.coverImage?.large || item.posterImage?.large || item.posterImage?.small || ""; }
function yearOf(item) { return item.startDate?.year || (typeof item.startDate === "string" ? item.startDate.slice(0,4) : "") || item.seasonYear || "—"; }
function releaseSeasonLabel(item){const status=String(item.status||"");if(status==="NOT_YET_RELEASED")return [item.seasonYear,item.season].filter(Boolean).join(" ")||"Not yet announced";return String(yearOf(item));}
function knownNumber(value){return value===null||value===undefined||value===""?null:Number(value);}
function scoreOf(item) { return item.averageScore ?? item.averageRating ?? item.meanScore ?? null; }
let liveSearchTimer;
function liveSearch(input, fn) { input.addEventListener("input",()=>{clearTimeout(liveSearchTimer);const value=input.value.trim();if(!value){const host=input.closest(".panel")?.querySelector(".compact-results");if(host)host.innerHTML="";return;}liveSearchTimer=setTimeout(fn,300);});}
function toast(message) { const el = $("#toast"); el.textContent = message; el.classList.add("show"); setTimeout(() => el.classList.remove("show"), 2200); }
function preferenceSelect(value, attrs = "") { return `<select class="preference-select" ${attrs}><option value="0" ${Number(value)===0?"selected":""}>Neutral</option><option value="1" ${Number(value)===1?"selected":""}>Like</option><option value="2" ${Number(value)===2?"selected":""}>Dislike</option></select>`; }
function mediaType(value = state.media) { return value === "ANIME" ? "ANIME" : "MANGA"; }
function mediaFormat(value = state.media) { return value === "LIGHT_NOVEL" ? "NOVEL" : undefined; }
function mediaCountry(value = state.media) { return value === "MANHWA" ? "KR" : undefined; }
function mediaLabel(value = state.media) { return ({ANIME:"Anime",MANHWA:"Manhwa",MANGA:"Manga",LIGHT_NOVEL:"Light Novel"})[value] || "Anime"; }
async function gql(query, variables = {}) {
  const response = await fetch(ANILIST, { method:"POST", headers:{"Content-Type":"application/json","Accept":"application/json"}, body:JSON.stringify({query,variables}) });
  if (!response.ok) throw new Error(`AniList request failed (${response.status})`);
  const result = await response.json();
  if (result.errors?.length) throw new Error(result.errors[0].message);
  return result.data;
}
const MEDIA_FIELDS = `id type format source status episodes chapters volumes season seasonYear startDate {year month day} averageScore meanScore popularity trending duration isAdult description(asHtml:false) genres tags {name rank category isMediaSpoiler} studios(isMain:true) {nodes {id name}} staff(perPage:5, sort:RELEVANCE) {edges {node {id name {full}} role}} title {english romaji native} coverImage {large extraLarge} bannerImage siteUrl relations {edges {relationType(version:2) node {id type episodes duration}}}`;
async function searchAniList(term = "", selectedMedia = state.media, extra = {}) {
  const query = `query($search:String,$type:MediaType,$sort:[MediaSort],$genre:[String],$tag:[String],$year:Int,$format:MediaFormat,$country:CountryCode){Page(perPage:30){media(search:$search,type:$type,sort:$sort,genre_in:$genre,tag_in:$tag,seasonYear:$year,format:$format,countryOfOrigin:$country,isAdult:false){${MEDIA_FIELDS}}}}`;
  const variables = {
    search: term || undefined,
    type: mediaType(selectedMedia),
    sort: extra.sort || ["POPULARITY_DESC"],
    genre: extra.genre ? [extra.genre] : undefined,
    tag: extra.tag ? [extra.tag] : undefined,
    year: extra.year ? Number(extra.year) : undefined,
    format: extra.format || mediaFormat(selectedMedia),
    country: extra.country || mediaCountry(selectedMedia) || undefined
  };
  const data = await gql(query, variables);
  return data.Page.media;
}
async function getKitsu(term, selectedMedia = state.media) {
  const type = mediaType(selectedMedia) === "ANIME" ? "anime" : "manga";
  const response = await fetch(`${KITSU}/${type}?filter[text]=${encodeURIComponent(term)}&page[limit]=20&sort=-userCount`);
  if (!response.ok) throw new Error("Kitsu unavailable");
  const json = await response.json();
  return (json.data || []).map(item => ({
    id:`kitsu-${item.id}`, kitsuId:item.id, type:mediaType(selectedMedia),
    title:{english:item.attributes.titles?.en || item.attributes.canonicalTitle,romaji:item.attributes.canonicalTitle},
    averageScore:item.attributes.averageRating ? Number(item.attributes.averageRating) : null,
    popularity:item.attributes.userCount, episodes:item.attributes.episodeCount, chapters:item.attributes.chapterCount,
    startDate:{year:Number((item.attributes.startDate || "").slice(0,4)) || null},
    format:item.attributes.subtype, description:item.attributes.synopsis, posterImage:item.attributes.posterImage,
    coverImage:null, siteUrl:`https://kitsu.io/${type}/${item.id}`, genres:[], tags:[], studios:{nodes:[]}, staff:{edges:[]}, source:"Kitsu"
  }));
}
async function findTitles(term, selectedMedia = state.media) {
  try { return await searchAniList(term, selectedMedia); }
  catch { try { return await getKitsu(term, selectedMedia); } catch { return []; } }
}
function card(item) {
  const title = escapeHTML(cleanTitle(item));
  const image = imageOf(item);
  const score = item._weightedScore ?? scoreOf(item);
  const scoreText = score ? `${item._weightedScore !== undefined ? "W " : "★ "}${Math.round(Number(score))}${Number(score)>10?"%":""}` : "";
  const why = item._whyLiked ? `<p class="recommend-why">${escapeHTML(item._whyLiked)}</p><button class="find-similar-button" data-similar-id="${escapeHTML(item.id)}" type="button">Find similar</button>` : "";
  return `<article class="anime-card ${item._whyLiked?"recommendation-card":""}" data-id="${escapeHTML(item.id)}"><div class="poster-wrap">${image?`<img loading="lazy" src="${escapeHTML(image)}" alt="${title} poster">`:""}${scoreText?`<span class="score-pill">${scoreText}</span>`:""}</div><div class="card-title">${title}</div><div class="card-sub">${escapeHTML(item.format || "")} ${yearOf(item)!=="—"?`· ${yearOf(item)}`:""}</div>${why}</article>`;
}
function bindCards(root = document) {
  root.querySelectorAll(".anime-card[data-id]").forEach(el => el.addEventListener("click", event => { if(event.target.closest("button")) return; openDetail(el.dataset.id); }));
  root.querySelectorAll("[data-similar-id]").forEach(button=>button.addEventListener("click",event=>{event.stopPropagation();findSimilarTitles(button.dataset.similarId);}));
}

const CATALOG_DB="anime-finder-catalog";
function openCatalogDB(){return new Promise((resolve,reject)=>{const request=indexedDB.open(CATALOG_DB,1);request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains("titles"))request.result.createObjectStore("titles",{keyPath:"key"});};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
async function saveCatalog(media,items){const db=await openCatalogDB();return new Promise((resolve,reject)=>{const tx=db.transaction("titles","readwrite");tx.objectStore("titles").put({key:media,updatedAt:Date.now(),items});tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};});}
async function readCatalog(media){try{const db=await openCatalogDB();return await new Promise((resolve,reject)=>{const req=db.transaction("titles","readonly").objectStore("titles").get(media);req.onsuccess=()=>{db.close();resolve(req.result||null);};req.onerror=()=>{db.close();reject(req.error);};});}catch{return null;}}
let rankingsRequestId = 0;
async function loadRankings() {
  const requestId = ++rankingsRequestId;
  const selectedMedia = state.media;
  const host = $("#rankingSections");
  host.innerHTML = "";
  let cachedItems = [];
  const configs = [
    {title:"Trending This Week",sort:["TRENDING_DESC"]},
    {title:selectedMedia === "ANIME" ? "Top Airing Anime" : "Currently Publishing",sort:["POPULARITY_DESC"],status:"RELEASING"},
    {title:"Top Upcoming",sort:["POPULARITY_DESC"],status:"NOT_YET_RELEASED"},
    {title:"Highest Rated",sort:["SCORE_DESC"]},
    {title:"All-Time Most Popular",sort:["POPULARITY_DESC"]}
  ];
  for (const config of configs) {
    const section = document.createElement("section");
    section.className = "ranking-block";
    section.innerHTML = `<div class="ranking-head"><h2>${escapeHTML(config.title)}</h2><button class="text-button view-all">View all →</button></div><div class="horizontal-row"><div class="loading">Loading collection…</div></div>`;
    host.append(section);
    section.querySelector(".view-all").addEventListener("click", () => {
      state.filters.sort = config.title.includes("Rated") ? "Score" : config.title.includes("Trending") ? "Trending" : "Popular";
      save("af-filters",state.filters);
      openPage("recommendations");
      renderFilters();
      makeRecommendations();
    });
    try {
      const query = `query($type:MediaType,$sort:[MediaSort],$status:MediaStatus,$format:MediaFormat,$country:CountryCode){Page(perPage:16){media(type:$type,sort:$sort,status:$status,format:$format,countryOfOrigin:$country,isAdult:false){${MEDIA_FIELDS}}}}`;
      const data = await gql(query,{type:mediaType(selectedMedia),sort:config.sort,status:config.status,format:mediaFormat(selectedMedia),country:mediaCountry(selectedMedia)});
      if(requestId!==rankingsRequestId)return;
      let shelf = data.Page.media || [];
      cachedItems = [...new Map([...cachedItems,...shelf].map(item=>[String(item.id),item])).values()];
      saveCatalog(selectedMedia,cachedItems).catch(()=>{});
      if (config.title.includes("Rated")) {
        const validScores = shelf.map(item => Number(item.meanScore || item.averageScore || 0)).filter(Boolean);
        const communityMean = validScores.length ? validScores.reduce((a,b)=>a+b,0)/validScores.length : 70;
        const minimumWeight = 500;
        shelf = shelf.map(item => {
          const average = Number(item.meanScore || item.averageScore || 0);
          const votes = Number(item.popularity || 0);
          return {...item,_weightedScore:(votes*average + minimumWeight*communityMean)/(votes+minimumWeight)};
        }).sort((a,b)=>b._weightedScore-a._weightedScore);
      }
      section.querySelector(".horizontal-row").innerHTML = shelf.length ? shelf.map(card).join("") : '<div class="empty-state">No titles found.</div>';
      bindCards(section);
    } catch {
      if(requestId!==rankingsRequestId)return;
      const cached=await readCatalog(selectedMedia);
      if(cached?.items?.length){let shelf=cached.items.filter(item=>!config.status||item.status===config.status);if(config.title.includes("Trending"))shelf.sort((a,b)=>(b.trending||0)-(a.trending||0));else if(config.title.includes("Rated"))shelf.sort((a,b)=>(b.averageScore||0)-(a.averageScore||0));else shelf.sort((a,b)=>(b.popularity||0)-(a.popularity||0));section.querySelector(".horizontal-row").innerHTML=shelf.slice(0,16).map(card).join("");bindCards(section);}else section.querySelector(".horizontal-row").innerHTML = '<div class="empty-state">Could not load this collection right now. Please try again later.</div>';
    }
  }
}
async function getKitsuById(id) {
  try {
    const type = mediaType() === "ANIME" ? "anime" : "manga";
    const response = await fetch(`${KITSU}/${type}/${id}`);
    const json = await response.json();
    const item = json.data;
    if (!item) return null;
    return {id:`kitsu-${id}`,type:mediaType(),description:item.attributes.synopsis,title:{english:item.attributes.titles?.en || item.attributes.canonicalTitle,romaji:item.attributes.canonicalTitle},averageScore:item.attributes.averageRating,popularity:item.attributes.userCount,episodes:item.attributes.episodeCount,chapters:item.attributes.chapterCount,startDate:{year:Number((item.attributes.startDate||"").slice(0,4))||null},format:item.attributes.subtype,description:item.attributes.synopsis,posterImage:item.attributes.posterImage,siteUrl:`https://kitsu.io/${type}/${id}`};
  } catch { return null; }
}
async function getMALById(id){try{const kind=state.media==="ANIME"?"anime":"manga";const r=await fetch(`https://api.jikan.moe/v4/${kind}/${encodeURIComponent(id)}/full`);if(!r.ok)throw new Error();const d=(await r.json()).data;return{id:`mal-${d.mal_id}`,type:kind==="anime"?"ANIME":"MANGA",title:{english:d.title_english||d.title,romaji:d.title},format:d.type,status:d.status?.toUpperCase().replaceAll(" ","_")||"UNKNOWN",episodes:d.episodes,chapters:d.chapters,volumes:d.volumes,startDate:{year:d.year||Number((d.aired?.from||d.published?.from||"").slice(0,4))||null},season:d.season?.toUpperCase()||null,seasonYear:d.year||null,averageScore:d.score?Math.round(d.score*10):null,isAdult:null,description:d.synopsis||"",coverImage:{large:d.images?.jpg?.large_image_url||d.images?.jpg?.image_url||""},bannerImage:"",siteUrl:d.url,genres:(d.genres||[]).map(x=>x.name),tags:[],studios:{nodes:(d.studios||[]).map(x=>({name:x.name}))},staff:{edges:[]},externalLinks:[],streamingEpisodes:[]};}catch{return null;}}
async function openDetail(id) {
  let item = null;
  if (String(id).startsWith("kitsu-")) item = await getKitsuById(String(id).replace("kitsu-",""));
  else if(String(id).startsWith("mal-")) item = await getMALById(String(id).replace("mal-",""));
  else {
    const query = `query($id:Int){Media(id:$id){${MEDIA_FIELDS} externalLinks {site url} streamingEpisodes {title thumbnail url site}}}`;
    try { item = (await gql(query,{id:Number(id)})).Media; } catch { toast("Couldn't load title details"); return; }
  }
  if (!item) return;
  const title = cleanTitle(item), image = imageOf(item), description = (item.description || "").replace(/<[^>]*>/g," ");
  const isAnime = item.type === "ANIME" || state.media === "ANIME";
  const isMovie = isAnime && String(item.format||"").toUpperCase() === "MOVIE";
  const count = isMovie ? (item.duration || 0) : isAnime ? (item.episodes || 0) : (item.chapters || 0);
  const countLabel = isMovie ? "minutes" : isAnime ? "episodes" : "chapters";
  const savedEntry=state.list.find(entry=>String(entry.id)===String(item.id));
  const demographic=(item.tags||[]).filter(tag=>/demographic/i.test(tag.category||"")).map(tag=>tag.name).join(", ")||"Not provided by catalog";
  const rating=item.isAdult===true?"Adult":item.isAdult===false?"Not adult-flagged":"Not provided by catalog";
  const tags = (item.tags || []).filter(tag => tag.rank >= 50).slice(0,12).map(tag => tag.name);
  const studios = item.studios?.nodes?.map(studio => studio.name).join(", ") || "";
  const external = (item.externalLinks || []).filter(link => /official|crunchyroll|netflix|hulu|hidive|amazon|youtube/i.test(link.site)).slice(0,4);
  const entries = count ? Array.from({length:Math.min(count,100)},(_,index) => {
    const number = index + 1;
    const label = isAnime ? `Episode ${number}` : `Chapter ${number}`;
    return `<div class="episode-row"><span>${label}</span><span class="muted small">${isAnime ? "Episode" : "Chapter"}</span></div>`;
  }).join("") : '<div class="muted small">Episode or chapter counts are not available for this title.</div>';
  $("#detailContent").innerHTML = `<div class="detail-cover" style="background-image:url('${escapeHTML(item.bannerImage || image)}')"></div><div class="detail-inner"><div class="detail-top"><img class="detail-poster" src="${escapeHTML(image)}" alt=""><div class="detail-title"><h2>${escapeHTML(title)}</h2><div class="muted small">${escapeHTML(item.title?.romaji || "")} · ${yearOf(item)} · ${escapeHTML(item.format || "")}</div><div class="detail-meta"><span class="meta-tag">★ ${scoreOf(item)?Math.round(Number(scoreOf(item))):"N/A"}</span><span class="meta-tag">${count || "?"} ${countLabel}</span><span class="meta-tag">${escapeHTML(item.status || "Unknown status")}</span><span class="meta-tag">Demographic: ${escapeHTML(demographic)}</span><span class="meta-tag">Rating: ${escapeHTML(rating)}</span><span class="meta-tag">Release: ${escapeHTML(releaseSeasonLabel(item))}</span></div></div><button class="icon-button detail-close" id="detailClose" aria-label="Close details">×</button></div><p class="detail-description">${escapeHTML(description || "No description available.")}</p><div class="detail-meta">${(item.genres || []).map(genre=>`<span class="meta-tag">${escapeHTML(genre)}</span>`).join("")}${tags.map(tag=>`<span class="meta-tag">${escapeHTML(tag)}</span>`).join("")}</div><div class="muted small" style="margin-top:10px">${studios?`Studio: ${escapeHTML(studios)}`:""}</div><div class="detail-actions"><button class="primary-button" id="addToList">＋ Add to my list</button><a class="secondary-button" target="_blank" rel="noopener" href="${escapeHTML(item.siteUrl || "https://anilist.co/")}">Open AniList ↗</a></div><h3 class="detail-section-title">Your progress</h3><div class="progress-controls"><label>Status<select id="detailStatus"><option value="PLANNING">Plan to watch / read</option><option value="CURRENT">Watching / Reading</option><option value="COMPLETED">Completed</option><option value="PAUSED">Paused</option><option value="DROPPED">Dropped</option></select></label><label>${isAnime?"Episodes watched":"Chapters read"}<input id="detailProgress" type="number" min="0" max="${count||99999}" value="${savedEntry?.progress||0}"></label><button id="saveProgressButton" class="secondary-button">Save progress</button></div><h3 class="detail-section-title">Where to watch / official links</h3><div class="detail-actions">${external.length?external.map(link=>`<a class="secondary-button" target="_blank" rel="noopener" href="${escapeHTML(link.url)}">${escapeHTML(link.site)} ↗</a>`).join(""):`<span class="muted small">No official viewing links are listed by the catalog.</span>`}</div><h3 class="detail-section-title">${isMovie?"Runtime":"Episodes / Chapters"} <span class="muted small">· ${count ? (isMovie ? `${count} minutes` : `${count} total`) : "Unknown"}</span></h3><div class="episode-list">${entries}</div></div>`;
  $("#detailDialog").showModal();
  $("#detailClose").onclick = () => $("#detailDialog").close();
  $("#addToList").onclick = () => addListItem(item,true);
  if(savedEntry){$("#detailStatus").value=savedEntry.status||"PLANNING";}
  $("#saveProgressButton").onclick=()=>{let entry=state.list.find(row=>String(row.id)===String(item.id));if(!entry){addListItem(item,false);entry=state.list.find(row=>String(row.id)===String(item.id));}entry.status=$("#detailStatus").value;entry.progress=Math.max(0,Number($("#detailProgress").value)||0);entry.total=count||null;entry.media=item.type||state.media;save("af-list",state.list);renderMyList();toast("Progress saved");};
}
function addListItem(item, closeDialog = false) {
  const key = String(item.id);
  if (state.list.some(entry => String(entry.id) === key)) { toast("Already in your list"); return; }
  state.list.push({id:item.id,title:cleanTitle(item),image:imageOf(item),media:item.type||state.media,status:"PLANNING",progress:0,total:item.type==="ANIME"?item.episodes:(item.chapters||null),score:scoreOf(item),url:item.siteUrl||"",updatedAt:Date.now()});
  save("af-list",state.list);
  toast("Added to My list");
  if (closeDialog && $("#detailDialog").open) $("#detailDialog").close();
  renderMyList();
}
function renderMyList() {
  const items = state.list.filter(item => state.listFilter === "all" || item.status === state.listFilter);
  $("#myListGrid").innerHTML = items.length ? items.map(item => `<article class="anime-card list-card" data-id="${escapeHTML(item.id)}" data-media="${escapeHTML(item.media || "ANIME")}"><div class="poster-wrap">${item.image?`<img src="${escapeHTML(item.image)}" alt="">`:""}</div><div class="card-title">${escapeHTML(item.title)}</div><div class="card-sub">${escapeHTML(item.status)} · ${escapeHTML(mediaLabel(item.media || "ANIME"))}${item.progress!==undefined?` · ${item.progress}/${item.total||"?"}`:""}</div><select class="list-status" data-id="${escapeHTML(item.id)}"><option value="PLANNING" ${item.status==="PLANNING"?"selected":""}>Planning</option><option value="CURRENT" ${item.status==="CURRENT"?"selected":""}>Watching / Reading</option><option value="COMPLETED" ${item.status==="COMPLETED"?"selected":""}>Completed</option><option value="PAUSED" ${item.status==="PAUSED"?"selected":""}>Paused</option><option value="DROPPED" ${item.status==="DROPPED"?"selected":""}>Dropped</option></select><button class="text-button remove-list" data-id="${escapeHTML(item.id)}">Remove</button></article>`).join("") : '<div class="empty-state">Your list is empty. Search for a title above to add it.</div>';
  $$(".list-status").forEach(el => {el.onclick=event=>event.stopPropagation();el.onchange = () => { const item=state.list.find(entry=>String(entry.id)===el.dataset.id); if(item){item.status=el.value;save("af-list",state.list);renderMyList();} };});
  $$(".remove-list").forEach(el => {el.onclick = event => {event.stopPropagation();state.list=state.list.filter(entry=>String(entry.id)!==el.dataset.id);save("af-list",state.list);renderMyList();};});
  $$(".list-card[data-id]").forEach(el=>el.addEventListener("click",()=>{state.media=el.dataset.media||"ANIME";$("#mediaSelect").value=state.media;openDetail(el.dataset.id);}));
}
async function searchMyList() {
  const term = $("#myListSearch").value.trim();
  if (!term) return;
  const host = $("#myListSearchResults");
  host.innerHTML = '<div class="loading">Searching titles…</div>';
  const results = await findTitles(term,state.media);
  host.innerHTML = results.slice(0,10).map(item => {
    const added = state.list.some(entry=>String(entry.id)===String(item.id));
    return `<div class="compact-item"><img src="${escapeHTML(imageOf(item))}" alt=""><div class="grow"><strong>${escapeHTML(cleanTitle(item))}</strong><small>${escapeHTML(item.format||"")} · ${yearOf(item)}</small></div><button class="state-button add-list-result" data-result-id="${escapeHTML(item.id)}" ${added?"disabled":""}>${added?"Added":"＋ Add"}</button></div>`;
  }).join("") || '<div class="muted small">No titles found.</div>';
  const byId = new Map(results.map(item=>[String(item.id),item]));
  $$(".add-list-result").forEach(button => button.onclick = () => { const item=byId.get(button.dataset.resultId); if(item){addListItem(item,false);button.textContent="Added";button.disabled=true;} });
}

async function importByUsername(){const service=$("#importService").value,username=$("#importUsername").value.trim(),status=$("#importStatus");if(!username){status.textContent="Enter a username first.";return;}status.textContent="Loading public list…";try{let items=[];if(service==="ANILIST"){const q=`query($name:String,$type:MediaType){MediaListCollection(userName:$name,type:$type){lists{entries{status progress score media{id type format status episodes chapters seasonYear startDate{year} averageScore title{english romaji} coverImage{large} siteUrl}}}}}`;const data=await gql(q,{name:username,type:mediaType(state.media)});items=(data.MediaListCollection?.lists||[]).flatMap(x=>x.entries||[]).map(e=>({id:e.media.id,title:e.media.title.english||e.media.title.romaji,image:e.media.coverImage?.large||"",media:e.media.type||"ANIME",status:e.status||"PLANNING",progress:e.progress||0,total:e.media.episodes||e.media.chapters||null,score:e.score||null,url:e.media.siteUrl||""}));}else if(service==="KITSU"){const r=await fetch(`${KITSU}/users?filter[name]=${encodeURIComponent(username)}`);const j=await r.json();const user=j.data?.[0];if(!user)throw new Error("Kitsu user not found");const lr=await fetch(`${KITSU}/library-entries?filter[userId]=${user.id}&include=media&page[limit]=500`);const lj=await lr.json();const mediaMap=new Map((lj.included||[]).map(x=>[x.id,x]));items=(lj.data||[]).map(e=>{const m=mediaMap.get(e.relationships?.media?.data?.id);if(!m)return null;return{id:`kitsu-${m.id}`,title:m.attributes?.canonicalTitle||"Untitled",image:m.attributes?.posterImage?.small||"",media:m.type==="anime"?"ANIME":"MANGA",status:String(e.attributes?.status||"planning").toUpperCase()==="CURRENT"?"CURRENT":"PLANNING",progress:e.attributes?.progress||0,total:m.attributes?.episodeCount||m.attributes?.chapterCount||null};}).filter(Boolean);}else{let page=1,hasMore=true;while(hasMore&&items.length<1000){const malList=state.media==="ANIME"?"animelist":"mangalist";const r=await fetch(`https://api.jikan.moe/v4/users/${encodeURIComponent(username)}/${malList}?limit=100&page=${page}`);if(!r.ok)throw new Error("MyAnimeList public list could not be loaded. Check the username or try later.");const j=await r.json();for(const e of (j.data||[])){const m=e.node||e.entry||e.anime||{};const ls=e.list_status||e;const isAnime=state.media==="ANIME";const rawStatus=String(ls.status||"plan_to_watch").toLowerCase();items.push({id:`mal-${m.mal_id}`,title:m.title||"Untitled",image:m.images?.jpg?.image_url||"",media:isAnime?"ANIME":"MANGA",status:rawStatus.includes("watching")||rawStatus.includes("reading")?"CURRENT":rawStatus.includes("completed")?"COMPLETED":rawStatus.includes("on_hold")?"PAUSED":rawStatus.includes("dropped")?"DROPPED":"PLANNING",progress:isAnime?(ls.num_episodes_watched||0):(ls.num_chapters_read||0),total:isAnime?(m.episodes||null):(m.chapters||null),score:ls.score||null,url:m.url||""});}hasMore=Boolean(j.pagination?.has_next_page);page++;if(hasMore)await new Promise(resolve=>setTimeout(resolve,450));}}let merged=[...state.list];for(const item of items){const idx=merged.findIndex(x=>String(x.id)===String(item.id));if(idx<0)merged.push(item);else merged[idx]={...merged[idx],...item};}state.list=merged;save("af-list",merged);renderMyList();status.textContent=`Imported ${items.length} entries from ${service}.`;toast("List import complete");}catch(e){status.textContent=e.message||"Import failed. Check the username and try again.";}}
async function refreshAuth(){
  const user=await currentUser();
  $("#authStatus").textContent=!supabaseClient?"Add your Supabase URL and anon key in supabase-config.js to enable accounts.":user?`Signed in as ${user.email}`:"You are browsing as a guest. Sign in to sync your account and vote.";
  $("#signInButton").classList.toggle("hidden",!!user);$("#signOutButton").classList.toggle("hidden",!user);
  if(user){const {data}=await supabaseClient.from("anime_user_data").select("data").eq("user_id",user.id).maybeSingle();const profile=data?.data?.profile||{};$("#profileDisplayName").value=profile.displayName||user.user_metadata?.display_name||"";$("#profileBio").value=profile.bio||"";}
}
async function syncAccount(){const user=await currentUser();if(!user){toast("Sign in first");return;}if(!supabaseClient){toast("Configure Supabase first");return;}try{const payload={list:state.list,tags:state.tags,titlePrefs:state.titlePrefs,filters:state.filters,filterPrefs:state.filterPrefs};const {data:existing}=await supabaseClient.from("anime_user_data").select("data").eq("user_id",user.id).maybeSingle();payload.profile=existing?.data?.profile||{};const {error}=await supabaseClient.from("anime_user_data").upsert({user_id:user.id,data:payload,updated_at:new Date().toISOString()},{onConflict:"user_id"});if(error)throw error;toast("Account data synced");}catch(e){console.error(e);toast("Sync failed. Check Supabase tables and policies.");}}
async function loadAccountData(){const user=await currentUser();if(!user||!supabaseClient)return;try{const {data,error}=await supabaseClient.from("anime_user_data").select("data").eq("user_id",user.id).maybeSingle();if(error)throw error;const d=data?.data||{};if(Array.isArray(d.list)){state.list=d.list;localStorage.setItem("af-list",JSON.stringify(state.list));}for(const key of ["tags","titlePrefs","filters","filterPrefs"]){if(d[key]&&typeof d[key]==="object"){state[key]=d[key];localStorage.setItem(({tags:"af-tags",titlePrefs:"af-title-prefs",filters:"af-filters",filterPrefs:"af-filter-prefs"})[key],JSON.stringify(d[key]));}}renderMyList();renderFilters();}catch(e){console.error(e);toast("Could not load account data");}}
async function signInOrCreate(){if(!supabaseClient){toast("Add your Supabase URL and anon key first");return;}const email=prompt("Enter your email address:");if(!email)return;const password=prompt("Enter your password (at least 6 characters):");if(!password)return;const create=confirm("Create a new account? Choose Cancel if you already have an account.");const result=create?await supabaseClient.auth.signUp({email,password}):await supabaseClient.auth.signInWithPassword({email,password});if(result.error){alert(result.error.message);return;}if(create&&!result.data.session){alert("Account created. Check your email to confirm it, then sign in.");}else{await refreshAuth();await loadAccountData();toast("Signed in");}}
async function saveProfile(){const user=await currentUser();if(!user){toast("Sign in first");return;}const {data:existing}=await supabaseClient.from("anime_user_data").select("data").eq("user_id",user.id).maybeSingle();const payload=existing?.data||{};payload.profile={displayName:$("#profileDisplayName").value.trim().slice(0,40),bio:$("#profileBio").value.trim().slice(0,280)};const {error}=await supabaseClient.from("anime_user_data").upsert({user_id:user.id,data:payload,updated_at:new Date().toISOString()},{onConflict:"user_id"});$("#profileStatus").textContent=error?"Profile could not be saved.":"Profile saved.";if(error)console.error(error);}
async function searchVotes(){const term=$("#voteSearch").value.trim(),host=$("#voteSearchResults");if(!term)return;host.innerHTML='<div class="loading">Searching…</div>';const rows=await findTitles(term,state.media);host.innerHTML=rows.slice(0,8).map(x=>`<div class="compact-item"><img src="${escapeHTML(imageOf(x))}" alt=""><div class="grow"><strong>${escapeHTML(cleanTitle(x))}</strong><small>${escapeHTML(x.type||state.media)}</small></div><button class="secondary-button cast-vote" data-id="${escapeHTML(x.id)}" data-title="${escapeHTML(cleanTitle(x))}">Vote</button></div>`).join("")||'<p class="muted small">No titles found.</p>';$$('.cast-vote').forEach(b=>b.onclick=async()=>{const user=await currentUser();if(!user){toast("Sign in to vote");return;}const choice=prompt(`Vote for ${b.dataset.title}: enter 1 for upvote or -1 for downvote`);if(!["1","-1"].includes(choice))return;const {error}=await supabaseClient.from("anime_votes").upsert({user_id:user.id,media_id:b.dataset.id,title:b.dataset.title,value:Number(choice),updated_at:new Date().toISOString()},{onConflict:"user_id,media_id"});toast(error?"Vote could not be saved":"Vote saved");if(error)console.error(error);});}
async function loadForum(){const host=$("#forumPosts");if(!host||!supabaseClient)return;try{const {data,error}=await supabaseClient.from("anime_forum_posts").select("id,title,body,author,created_at").order("created_at",{ascending:false}).limit(100);if(error)throw error;host.innerHTML=(data||[]).map(x=>`<article class="panel forum-post"><h3>${escapeHTML(x.title)}</h3><p>${escapeHTML(x.body)}</p><small class="muted">${escapeHTML(x.author||"Community")} · ${new Date(x.created_at).toLocaleString()}</small></article>`).join("")||'<p class="muted small">No suggestions yet.</p>';}catch(e){console.error(e);host.innerHTML='<p class="muted small">Forum unavailable. Check the Supabase setup.</p>';}}
async function postForum(){
  const title=$("#forumTitle").value.trim(),body=$("#forumBody").value.trim(),status=$("#forumStatus"),button=$("#postForumButton");
  if(!supabaseClient){status.textContent="Supabase is not configured yet. Add your project URL and public key first.";return;}
  if(title.length<3||body.length<5){status.textContent="Please add a title and a suggestion with at least 5 characters.";return;}
  const user=await currentUser();const author=$("#profileDisplayName").value.trim()||user?.user_metadata?.display_name||user?.email?.split("@")[0]||"Guest";
  button.disabled=true;button.textContent="Sending…";status.textContent="Saving your suggestion and sending the email…";
  try{
    const {data:post,error}=await supabaseClient.from("anime_forum_posts").insert({user_id:user?.id||null,author:author.slice(0,40),title,body}).select("id").single();
    if(error)throw error;
    const {data:mail,error:mailError}=await supabaseClient.functions.invoke("send-suggestion-email",{body:{suggestionId:post.id}});
    if(mailError||mail?.emailSent!==true){status.textContent="Your suggestion was saved, but the email could not be sent. Check the Resend and Supabase Edge Function setup.";toast("Suggestion saved; email needs setup");}
    else{status.textContent="Your full suggestion was emailed to segarr1511@gmail.com and saved. Thank you!";toast("Suggestion emailed successfully");}
    $("#forumTitle").value="";$("#forumBody").value="";loadForum();
  }catch(error){console.error(error);status.textContent="Suggestion could not be submitted. Check your Supabase connection and try again.";}
  finally{button.disabled=false;button.textContent="Send suggestion";}
}


const FILTERS = [
 {key:"demographic",label:"Demographic",options:["Shounen","Shoujo","Seinen","Josei"]},
 {key:"format",label:"Format",options:["TV","TV_SHORT","MOVIE","SPECIAL","OVA","ONA","MANGA","NOVEL","ONE_SHOT"]},
 {key:"rating",label:"Content rating",options:["Safe","Mature"]},
 {key:"release",label:"Release status",options:["RELEASING","FINISHED","NOT_YET_RELEASED","HIATUS","CANCELLED"]}
];
function renderFilters(){
 const val=(key,def="")=>escapeHTML(state.filters[key]??def);
 const tile=(key,label,options)=>`<div class="filter-field"><label for="rec-${key}">${label}</label><select id="rec-${key}"><option value="">Any</option>${options.map(o=>`<option value="${escapeHTML(o)}" ${state.filters[key]===o?"selected":""}>${escapeHTML(o.replaceAll("_"," "))}</option>`).join("")}</select></div>`;
 const year=`<div class="filter-field"><label>Year</label><div class="range-fields"><input id="yearFrom" type="number" min="1960" max="2100" placeholder="From" value="${val("yearFrom")}"><span>–</span><input id="yearTo" type="number" min="1960" max="2100" placeholder="To" value="${val("yearTo")}"></div></div>`;
 const length=`<div class="filter-field"><label>${state.media==="ANIME"?"Episode length (count)":"Chapter length (count)"}</label><div class="range-fields"><input id="lengthMin" type="number" min="0" placeholder="Min" value="${val("lengthMin")}"><span>–</span><input id="lengthMax" type="number" min="0" placeholder="Max" value="${val("lengthMax")}"></div></div>`;
 const tags=`<div class="filter-field"><label>Tags</label><button type="button" id="openTags" class="filter-open">Choose genres, themes & moods</button></div>`;
 const sort=`<div class="filter-field"><label for="rec-sort">Sort by</label><select id="rec-sort"><option value="Popular">Popular</option><option value="Score">Highest score</option><option value="Trending">Trending</option><option value="Anime like / dislike">Your preferences</option><option value="Recently added">Recently added</option></select></div>`;
 const studio=`<div class="filter-field"><label for="rec-studio">Studio / Artist</label><input id="rec-studio" type="search" placeholder="Search studio or artist…" value="${val("studioArtist")}"></div>`;
 const author=`<div class="filter-field"><label for="rec-author">Author</label><input id="rec-author" type="search" placeholder="Search author…" value="${val("author")}"></div>`;
 const audio=tile("audio","Audio",["Dub","Sub"]);
 const rating=tile("ratingChoice","Content rating",["Safe","Mature"]);
 const release=tile("releaseChoice","Status",["RELEASING","FINISHED","NOT_YET_RELEASED","HIATUS"]);
 const source=tile("source","Source",["MANGA","NOVEL","ORIGINAL","LIGHT_NOVEL"]);
 const community=tile("community","Community match",["Any","Community-supported","High-confidence"]);
 const tagOptions=[...new Set(Object.values(TAGS).flat())];
 const tagTile=`<div class="filter-field"><label>Genres, themes & moods · tap 1× Like, 2× Dislike, 3× Neutral</label><div class="tri-options">${tagOptions.map(option=>{const pref=Number(state.filterPrefs[`tag:${option}`]||0);return `<button type="button" class="tri-option pref-${pref}" data-tri-key="tag:${escapeHTML(option)}" data-pref="${pref}"><span class="tri-square">${pref===1?"✓":pref===2?"×":""}</span>${escapeHTML(option)}</button>`;}).join("")}</div></div>`;
 const titleTile=`<div class="filter-field"><label>${mediaLabel()} like / dislike</label><input id="filterTitleSearch" type="search" placeholder="Search ${mediaLabel().toLowerCase()} titles…"><div id="filterTitleResults" class="compact-results"></div></div>`;
 $("#simpleFilters").innerHTML=[tags,sort,year,tile("format","Format",state.media==="ANIME"?["TV","TV_SHORT","MOVIE","SPECIAL","OVA","ONA"]:["MANGA","NOVEL","ONE_SHOT"]),studio,author,audio,rating,length,release,source,community].join("");
 $("#advancedFilters").innerHTML=tagTile+titleTile;
 const sortEl=$("#rec-sort");sortEl.value=state.filters.sort||"Popular";
 sortEl.onchange=()=>{state.filters.sort=sortEl.value;save("af-filters",state.filters);};
 ["yearFrom","yearTo","lengthMin","lengthMax"].forEach(id=>{const el=$("#"+id);el.onchange=()=>{state.filters[id]=el.value===""?"":Number(el.value);save("af-filters",state.filters);};});
 ["format","audio","ratingChoice","releaseChoice","source","community"].forEach(key=>{const el=$("#rec-"+key);el.value=state.filters[key]||"";el.onchange=()=>{state.filters[key]=el.value;save("af-filters",state.filters);};});
 ["studioArtist","author"].forEach(key=>{const el=$("#rec-"+key);el.oninput=()=>{state.filters[key]=el.value.trim();save("af-filters",state.filters);};});
 $$('[data-tri-key]').forEach(btn=>btn.onclick=()=>{const key=btn.dataset.triKey,next=(Number(btn.dataset.pref)+1)%3;state.filterPrefs[key]=next;save("af-filter-prefs",state.filterPrefs);btn.dataset.pref=String(next);btn.className=`tri-option pref-${next}`;btn.querySelector(".tri-square").textContent=next===1?"✓":next===2?"×":"";});
 $("#openTags").onclick=()=>$("#filtersDialog").showModal();
 liveSearch($("#filterTitleSearch"),searchFilterTitles);
 liveSearch($("#recommendationSearch"),async()=>{const term=$("#recommendationSearch").value.trim();if(!term)return;const found=await findTitles(term,state.media);$("#recommendationResults").innerHTML=found.map(card).join("")||'<div class="empty-state">No titles found.</div>';bindCards($("#recommendationResults"));$("#recommendationHeading").textContent=`Search results for ${escapeHTML(term)}`;});
}
async function searchFilterTitles(){const term=$("#filterTitleSearch").value.trim(),host=$("#filterTitleResults");if(!term)return;host.innerHTML='<div class="loading">Searching…</div>';const results=await findTitles(term,state.media);host.innerHTML=results.slice(0,8).map(item=>{const pref=Number(state.titlePrefs[item.id]||0);return `<div class="compact-item"><img src="${escapeHTML(imageOf(item))}" alt=""><div class="grow"><strong>${escapeHTML(cleanTitle(item))}</strong></div><button class="tri-option pref-${pref}" data-title-cycle="${escapeHTML(item.id)}" data-pref="${pref}"><span class="tri-square">${pref===1?"✓":pref===2?"×":""}</span>${pref===1?"Like":pref===2?"Dislike":"Neutral"}</button></div>`;}).join("")||'<p class="muted small">No titles found.</p>';$$('[data-title-cycle]').forEach(btn=>btn.onclick=()=>{const id=btn.dataset.titleCycle,next=(Number(state.titlePrefs[id]||0)+1)%3;state.titlePrefs[id]=next;save("af-title-prefs",state.titlePrefs);btn.dataset.pref=String(next);btn.className=`tri-option pref-${next}`;btn.querySelector(".tri-square").textContent=next===1?"✓":next===2?"×":"";btn.lastChild.textContent=next===1?"Like":next===2?"Dislike":"Neutral";});}
function matchPreference(matches, preference) { if (!preference || !matches) return 0; return preference===1 ? 7 : preference===2 ? -10 : 0; }
function estimatedRuntimeMinutes(item) {
  const own = (item.episodes || 1) * (item.duration || 24);
  const linked = (item.relations?.edges || []).filter(edge=>edge.node?.type===item.type && ["SEQUEL","PREQUEL"].includes(edge.relationType)).reduce((total,edge)=>total+(edge.node.episodes||0)*(edge.node.duration||item.duration||24),0);
  return own+linked;
}
function selectedFilterMatch(item,key,actualValue) {
  const desired = state.filters[key]; if (!desired) return 0;
  const matches = key==="year" ? String(actualValue||"").toLowerCase().includes(String(desired).toLowerCase()) : String(actualValue||"").toLowerCase() === String(desired).toLowerCase();
  return matchPreference(matches,Number(state.filterPrefs[key]||0));
}
function titleFeatureText(item){return `${(item.genres||[]).join(" ")} ${(item.tags||[]).map(t=>t.name).join(" ")} ${item.description||""}`.toLowerCase();}
function similarityBetween(a,b){
 const aGenres=new Set((a.genres||[]).map(x=>x.toLowerCase()));const bGenres=new Set((b.genres||[]).map(x=>x.toLowerCase()));
 const aTags=new Set((a.tags||[]).map(x=>(x.name||"").toLowerCase()));const bTags=new Set((b.tags||[]).map(x=>(x.name||"").toLowerCase()));
 const overlap=(x,y)=>{const common=[...x].filter(v=>v&&y.has(v)).length;return common/Math.max(1,new Set([...x,...y]).size);};
 const genre=overlap(aGenres,bGenres),tags=overlap(aTags,bTags);
 const descriptionA=new Set((a.description||"").toLowerCase().match(/[a-z]{4,}/g)||[]),descriptionB=new Set((b.description||"").toLowerCase().match(/[a-z]{4,}/g)||[]);
 const story=overlap(descriptionA,descriptionB);
 return Math.round((genre*.38+tags*.42+story*.20)*100);
}
async function communitySimilarityRows(seedIds){
 if(!supabaseClient||!seedIds.length)return [];
 try{const {data,error}=await supabaseClient.from("anime_similarity").select("title_a_id,title_b_id,media_type,similarity_score,reasons,source_name,source_url,confidence").in("title_a_id",seedIds).limit(1000);if(error)throw error;return data||[];}catch(e){console.info("Community similarity table is not configured yet",e);return [];}
}
async function getSimilaritySeeds(){
 const liked=Object.entries(state.titlePrefs).filter(([,pref])=>Number(pref)===1).map(([id])=>Number(id)).filter(Number.isInteger).filter(id=>id>0).slice(0,12);
 if(!liked.length)return [];
 try{const data=await gql(`query($ids:[Int]){Page(perPage:12){media(id_in:$ids){${MEDIA_FIELDS}}}}`,{ids:liked});return data.Page.media||[];}catch{return [];}
}
async function makeRecommendations(){
 const host=$("#recommendationResults");host.innerHTML='<div class="loading">Finding titles that match your taste…</div>';
 const sort=state.filters.sort==="Score"?["SCORE_DESC"]:state.filters.sort==="Trending"?["TRENDING_DESC"]:state.filters.sort==="Recently added"?["START_DATE_DESC"]:["POPULARITY_DESC"];
 let results=[];try{results=await searchAniList("",state.media,{sort});}catch{host.innerHTML='<div class="empty-state">The recommendation catalog could not be reached. Please try again.</div>';return;}
 const seeds=await getSimilaritySeeds();const seedIds=seeds.map(x=>String(x.id));const communityRows=await communitySimilarityRows(seedIds);
 const category=document.querySelector(".recommend-category.active")?.dataset.recCategory||"personal";
 results=results.map(item=>{
   let points=0;const why=[];
   const prefTags=Object.entries(state.filterPrefs).filter(([k,v])=>k.startsWith("tag:")&&Number(v)===1).map(([k])=>k.slice(4));
   const dislikedTags=Object.entries(state.filterPrefs).filter(([k,v])=>k.startsWith("tag:")&&Number(v)===2).map(([k])=>k.slice(4));
   const itemTags=[...(item.genres||[]),...(item.tags||[]).map(t=>t.name||"")].map(x=>x.toLowerCase());
   prefTags.forEach(tag=>{if(itemTags.includes(tag.toLowerCase())){points+=8;why.push(tag);}});
   dislikedTags.forEach(tag=>{if(itemTags.includes(tag.toLowerCase()))points-=12;});
   const studioNames=(item.studios?.nodes||[]).map(x=>x.name||"").join(" ").toLowerCase();const staffNames=(item.staff?.edges||[]).map(x=>x.node?.name?.full||x.node?.name||"").join(" ").toLowerCase();
   if(state.filters.studioArtist&&!(studioNames+" "+staffNames).includes(state.filters.studioArtist.toLowerCase()))return null;
   if(state.filters.author&&!staffNames.includes(state.filters.author.toLowerCase()))return null;
   if(state.filters.yearFrom||state.filters.yearTo){const y=Number(yearOf(item));if(!y||(state.filters.yearFrom&&y<Number(state.filters.yearFrom))||(state.filters.yearTo&&y>Number(state.filters.yearTo)))return null;}
   if(state.filters.format&&String(item.format||"")!==state.filters.format)return null;
   if(state.filters.releaseChoice&&String(item.status||"")!==state.filters.releaseChoice)return null;
   if(state.filters.ratingChoice==="Safe"&&item.isAdult===true)return null;if(state.filters.ratingChoice==="Mature"&&item.isAdult!==true)return null;
   if(state.filters.source&&String(item.source||"")!==state.filters.source)return null;
   const count=item.type==="ANIME"?knownNumber(item.episodes):knownNumber(item.chapters);
   if((state.filters.lengthMin!==undefined&&state.filters.lengthMin!=="")||(state.filters.lengthMax!==undefined&&state.filters.lengthMax!=="")){if(count===null||(state.filters.lengthMin!==""&&state.filters.lengthMin!==undefined&&count<Number(state.filters.lengthMin))||(state.filters.lengthMax!==""&&state.filters.lengthMax!==undefined&&count>Number(state.filters.lengthMax)))return null;}
   const likedSeeds=seeds.map(seed=>({seed,score:similarityBetween(item,seed)})).sort((a,b)=>b.score-a.score);
   const best=likedSeeds[0];if(best&&best.score>=12){points+=best.score*.45;why.push(`similar to ${cleanTitle(best.seed)}`);}
   const community=communityRows.filter(row=>String(row.title_b_id)===String(item.id)||String(row.title_a_id)===String(item.id));
   const communityScore=community.length?Math.max(...community.map(r=>Number(r.similarity_score)||0)):0;
   if(communityScore){points+=communityScore*.35;why.push("community-supported similarity");}
   if(state.filters.community==="Community-supported"&&!communityScore)return null;
   if(state.filters.community==="High-confidence"&&!community.some(r=>Number(r.confidence)>=80))return null;
   if(state.titlePrefs[String(item.id)]===2)return null;
   if(state.titlePrefs[String(item.id)]===1)points+=18;
   return {...item,_preferenceScore:points,_communityScore:communityScore,_whyLiked:why.length?`Why: ${why.slice(0,3).join(" · ")}`:"Matches your selected media type and ranking preferences."};
 }).filter(Boolean);
 if(category==="gems")results=results.filter(x=>Number(x.popularity||0)<15000&&Number(x.averageScore||x.meanScore||0)>=70);
 if(category==="community")results=results.filter(x=>x._communityScore>0);
 if(category==="similar")results=results.filter(x=>x._whyLiked?.includes("similar to"));
 results.sort((a,b)=>b._preferenceScore-a._preferenceScore);
 host.innerHTML=results.length?results.slice(0,24).map(card).join(""):'<div class="empty-state">No matches yet. Add some liked titles, broaden your filters, or add permitted community similarity records to Supabase.</div>';
 bindCards(host);
}
async function findSimilarTitles(id){
 const host=$("#recommendationResults");host.innerHTML='<div class="loading">Finding titles similar to this one…</div>';
 try{const data=await gql(`query($id:Int){Media(id:$id){${MEDIA_FIELDS}}}`,{id:Number(id)});const seed=data.Media;if(!seed)throw new Error("Title not found");const results=await searchAniList("",state.media,{sort:["POPULARITY_DESC"]});const ranked=results.filter(x=>String(x.id)!==String(id)).map(x=>({...x,_similarity:similarityBetween(x,seed),_whyLiked:`Similar to ${cleanTitle(seed)} by genres, themes and story details.`})).sort((a,b)=>b._similarity-a._similarity).slice(0,24);host.innerHTML=ranked.map(x=>`<div class="similarity-score">${x._similarity}% similar</div>${card(x)}`).join("")||'<div class="empty-state">No similar titles found.</div>';bindCards(host);$("#recommendationHeading").textContent=`Similar to ${cleanTitle(seed)}`;}catch{host.innerHTML='<div class="empty-state">Could not load similar titles right now.</div>';}
}
async function loadCalendar() {
  const host=$("#calendarList");

  host.innerHTML='<div class="loading">Loading upcoming episodes…</div>';
  try {
    const query=`query{Page(page:1,perPage:60){airingSchedules(notYetAired:true,sort:TIME){id airingAt timeUntilAiring episode media{id title{english romaji} coverImage{large} siteUrl format seasonYear}}}}`;
    const data=await gql(query);const rows=(data.Page.airingSchedules||[]).sort((a,b)=>a.airingAt-b.airingAt);
    if(!rows.length){host.innerHTML='<div class="empty-state">No upcoming episodes were returned.</div>';return;}
    const groups=new Map();
    rows.forEach(item=>{const date=new Date(item.airingAt*1000);const key=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);});
    host.innerHTML=[...groups.entries()].map(([key,items])=>{
      const date=new Date(`${key}T12:00:00`);
      const heading=date.toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric",year:"numeric"});
      const cards=items.map(item=>{
        const time=new Date(item.airingAt*1000);
        return `<div class="calendar-item"><div class="calendar-time">${time.toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"})}</div><div class="calendar-title-block">${item.media.coverImage?.large?`<img src="${escapeHTML(item.media.coverImage.large)}" alt="">`:""}<strong>${escapeHTML(item.media.title.english||item.media.title.romaji)}</strong><small>${escapeHTML(item.media.format||"Anime")} · ${escapeHTML(item.media.seasonYear||"")} · airs in ${formatDuration(item.timeUntilAiring)}</small></div><span class="episode-number">EP ${item.episode}</span></div>`;
      }).join("");
      return `<section class="calendar-day-group"><h2>${heading}</h2>${cards}</section>`;
    }).join("");
  } catch { host.innerHTML='<div class="empty-state">Calendar data could not be loaded right now. Please refresh or try again later.</div>'; }
}
function formatDuration(seconds) { const days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600);return days?`${days}d ${hours}h`:`${hours}h`; }
function renderNewsSources() { /* The News page intentionally uses one combined All Sources feed. */ }
async function loadNews() {
  const host=$("#newsList");host.innerHTML='<div class="loading">Loading recent anime news from all sources…</div>';
  const all=[];
  await Promise.all(SOURCES.map(async source=>{
    try {
      const url=`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(source.url)}`;
      const response=await fetch(url);if(!response.ok)throw new Error("Feed unavailable");
      const json=await response.json();
      (json.items||[]).slice(0,10).forEach(item=>all.push({source:source.name,title:item.title,link:item.link,date:item.pubDate,description:(item.description||"").replace(/<[^>]*>/g," ").slice(0,180),image:item.thumbnail||item.enclosure?.link||""}));
    } catch { /* Continue loading the other feeds if one source is unavailable. */ }
  }));
  all.sort((a,b)=>new Date(b.date)-new Date(a.date));
  host.innerHTML=all.length?all.slice(0,36).map(item=>`<article class="news-card">${item.image?`<img loading="lazy" src="${escapeHTML(item.image)}" alt="">`:""}<div class="news-card-body"><p>${escapeHTML(item.source)} · ${item.date?new Date(item.date).toLocaleDateString():"Recent"}</p><h2>${escapeHTML(item.title)}</h2><p>${escapeHTML(item.description)}</p><a href="${escapeHTML(item.link)}" target="_blank" rel="noopener">Read original article ↗</a></div></article>`).join(""):'<div class="empty-state">The feeds could not be loaded right now. Try refreshing, or visit Anime News Network, Anime Trending or Otaku USA directly.</div>';
}
function extractClueWords(text) {
  const stop=new Set(["about","after","again","also","anime","that","with","from","there","where","when","what","which","they","them","this","have","has","were","was","the","and","for","into","then","than","girl","boy","show","series","someone","something","remember"]);
  return [...new Set((text.toLowerCase().match(/[a-z0-9-]{3,}/g)||[]).filter(word=>!stop.has(word)))].slice(0,6);
}
async function findByClues(text) {
  const words=extractClueWords(text);if(!words.length)return [];
  const searches=await Promise.all(words.slice(0,4).map(word=>findTitles(word,state.media)));
  const pool=[...new Map(searches.flat().map(item=>[String(item.id),item])).values()];
  return pool.map(item=>{
    const hay=(cleanTitle(item)+" "+(item.description||"")+" "+(item.genres||[]).join(" ")+" "+(item.tags||[]).map(tag=>tag.name).join(" ")).toLowerCase();
    const score=words.reduce((count,word)=>count+(hay.includes(word)?1:0),0);
    return {...item,_finderScore:score,_finderSource:"Memory clues"};
  }).filter(item=>item._finderScore>0).sort((a,b)=>b._finderScore-a._finderScore);
}
async function findByScene(file) {
  const body=new FormData();body.append("image",file);
  const response=await fetch("https://api.trace.moe/search?anilistInfo",{method:"POST",body});
  if(!response.ok)throw new Error(`Screenshot matcher returned ${response.status}`);
  const json=await response.json();
  return (json.result||[]).map(result=>{
    const anime=result.anilist||{};
    return {id:anime.id,type:"ANIME",title:anime.title||{},format:anime.format,episodes:anime.episodes,seasonYear:anime.seasonYear,averageScore:anime.meanScore,coverImage:anime.coverImage, bannerImage:anime.bannerImage,siteUrl:`https://anilist.co/anime/${anime.id}`,genres:anime.genres||[],tags:(anime.tags||[]).map(tag=>typeof tag==="string"?{name:tag}:tag),description:"",_finderScore:Math.round((result.similarity||0)*100),_finderSource:"Screenshot match",_episode:result.episode,_time:result.from};
  });
}
async function combinedFinder() {
  const clues=$("#finderClues").value.trim();const file=$("#sceneFile").files[0];const host=$("#finderResults");const status=$("#finderStatus");
  if(!clues&&!file){toast("Add a description, a screenshot, or both first.");return;}
  status.textContent="Combining your clues and screenshot matches…";host.innerHTML='<div class="loading">Searching for possible matches…</div>';
  const tasks=[];
  if(clues)tasks.push(findByClues(clues));
  if(file)tasks.push(findByScene(file));
  const settled=await Promise.allSettled(tasks);const clueResults=settled.find((_,index)=>clues&&index===0)?.status==="fulfilled"&&clues?settled[0].value:[];
  const sceneIndex=clues?1:0;const sceneResults=file&&settled[sceneIndex]?.status==="fulfilled"?settled[sceneIndex].value:[];
  const merged=new Map();
  clueResults.forEach(item=>merged.set(String(item.id),{...item,_clueFound:true}));
  sceneResults.forEach(item=>{const key=String(item.id);if(merged.has(key)){const existing=merged.get(key);merged.set(key,{...existing,...item,_clueFound:true,_sceneFound:true,_finderScore:(existing._finderScore||0)+(item._finderScore||0)+20});}else merged.set(key,{...item,_sceneFound:true});});
  const results=[...merged.values()].sort((a,b)=>(b._finderScore||0)-(a._finderScore||0));
  host.innerHTML=results.length?results.slice(0,24).map(item=>`<div class="finder-result-wrap">${card(item)}<div class="finder-match-note">${item._clueFound&&item._sceneFound?"Matched both clues + screenshot":item._sceneFound?`Screenshot match · ${item._finderScore}%`:"Memory clue match"}</div></div>`).join(""):'<div class="empty-state">No close matches were found. Try a different scene or add more specific details.</div>';
  bindCards(host);
  const failures=settled.filter(result=>result.status==="rejected");
  status.textContent=failures.length?"One search source could not be reached; showing the matches from the other source.":"Search complete. Results from both inputs are combined when both were provided.";
}
function openPage(page) {
  state.page=page;
  $$(".page").forEach(section=>section.classList.toggle("active",section.id===`page-${page}`));
  $$(".menu-link").forEach(button=>button.classList.toggle("active",button.dataset.page===page));
  closeMenu();
  if(page==="discover")loadRankings();
  if(page==="mylist")renderMyList();
  if(page==="account")refreshAuth();if(page==="forum")loadForum();
  if(page==="calendar"){state.media="ANIME";$("#mediaSelect").value="ANIME";loadCalendar();}
  if(page==="news")loadNews();
  if(page==="recommendations"){renderFilters();makeRecommendations();}
}
function closeMenu() { $("#sideMenu").classList.remove("open");$("#menuScrim").classList.remove("show");$("#menuButton").setAttribute("aria-expanded","false");$("#sideMenu").setAttribute("aria-hidden","true"); }
function openMenu() { $("#sideMenu").classList.add("open");$("#menuScrim").classList.add("show");$("#menuButton").setAttribute("aria-expanded","true");$("#sideMenu").setAttribute("aria-hidden","false"); }
function setMedia(value) {
  if(state.page==="calendar") value="ANIME";
  state.media=value;$("#mediaSelect").value=value;
  if(state.page==="discover")loadRankings();
  if(state.page==="recommendations"){renderFilters();makeRecommendations();}
  if(state.page==="mylist")searchMyList();
}
function init() {
  $("#menuButton").onclick=openMenu;$("#closeMenu").onclick=closeMenu;$("#menuScrim").onclick=closeMenu;
  $$(".menu-link").forEach(button=>button.onclick=()=>openPage(button.dataset.page));
  $("#mediaSelect").value=state.media;$("#mediaSelect").onchange=event=>setMedia(event.target.value);
  $("#applyRecommendations").onclick=makeRecommendations;
  $("#resetFilters").onclick=()=>{state.filters={};state.filterPrefs={};save("af-filters",state.filters);save("af-filter-prefs",state.filterPrefs);renderFilters();};


  $("#refreshCalendar").onclick=loadCalendar;$("#refreshNews").onclick=loadNews;
  $("#advancedToggle").onclick=()=>$("#filtersDialog").showModal();$("#closeFilters").onclick=()=>$("#filtersDialog").close();
  $$(".recommend-category").forEach(button=>button.onclick=()=>{$$(".recommend-category").forEach(x=>x.classList.toggle("active",x===button));$("#recommendationHeading").textContent=({personal:"Picked for you",similar:"Similar to your favorites",gems:"Hidden gems",community:"Community favorites"})[button.dataset.recCategory];makeRecommendations();});
  $("#combinedFinderButton").onclick=combinedFinder;
  $("#sceneFile").onchange=event=>{const file=event.target.files[0];if(!file){$("#scenePreviewWrap").classList.add("hidden");return;}const preview=$("#scenePreview");preview.src=URL.createObjectURL(file);$("#scenePreviewWrap").classList.remove("hidden");};
  $("#myListSearchButton").onclick=searchMyList;$("#myListSearch").addEventListener("keydown",event=>{if(event.key==="Enter")searchMyList();});liveSearch($("#myListSearch"),searchMyList);
  $$(".list-tab").forEach(button=>button.onclick=()=>{$$(".list-tab").forEach(tab=>tab.classList.toggle("active",tab===button));state.listFilter=button.dataset.list;renderMyList();});
  $("#exportList").onclick=()=>{const blob=new Blob([JSON.stringify({version:1,exportedAt:new Date().toISOString(),items:state.list},null,2)],{type:"application/json"});const link=document.createElement("a");link.href=URL.createObjectURL(blob);link.download="anime-finder-list.json";link.click();URL.revokeObjectURL(link.href);};
  $("#importList").onchange=async event=>{try{const file=event.target.files[0];if(!file)return;const data=JSON.parse(await file.text());const items=Array.isArray(data)?data:data.items;if(!Array.isArray(items))throw new Error("Invalid list");const merged=[...state.list];items.forEach(item=>{if(!merged.some(existing=>String(existing.id)===String(item.id)))merged.push(item);});state.list=merged;save("af-list",merged);renderMyList();toast("List imported");}catch{toast("That JSON file could not be imported");}event.target.value="";};
  renderFilters();renderMyList();
  // Load the default Anime collections immediately; do not wait for a dropdown change.
  state.media="ANIME";$("#mediaSelect").value="ANIME";
  loadRankings();
  $("#importUsernameButton").onclick=importByUsername;$("#signInButton").onclick=signInOrCreate;$("#signOutButton").onclick=async()=>{await supabaseClient.auth.signOut();await refreshAuth();toast("Signed out");};$("#syncAccountButton").onclick=syncAccount;$("#saveProfileButton").onclick=saveProfile;
  $("#voteSearchButton").onclick=searchVotes;liveSearch($("#voteSearch"),searchVotes);$("#postForumButton").onclick=postForum;
  if(supabaseClient){supabaseClient.auth.onAuthStateChange(async(_event,session)=>{await refreshAuth();if(session?.user)await loadAccountData();});}
  refreshAuth();
}
document.addEventListener("DOMContentLoaded",init);
