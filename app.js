const ANILIST = "https://graphql.anilist.co";
const KITSU = "https://kitsu.io/api/edge";
const TENRAI = "https://api.tenrai.org/v1";
const traceFinderCache = new Map();
const tenraiAllowed = () => window.TENRAI_PARENT_GUARDIAN_APPROVED === true;
const anilistAllowed = () => window.ANILIST_WRITTEN_PERMISSION === true;
const supabaseClient = (window.supabase && window.SUPABASE_URL && window.SUPABASE_ANON_KEY && !window.SUPABASE_URL.includes("YOUR_PROJECT_REF") && !window.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE"))
  ? window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY) : null;
function supabaseConfigProblem(){
  if(!window.supabase)return "The Supabase client library did not load. Check the internet connection or CDN script.";
  if(!window.SUPABASE_URL||window.SUPABASE_URL.includes("YOUR_PROJECT_REF"))return "The Supabase Project URL is still a placeholder in supabase-config.js.";
  if(!window.SUPABASE_ANON_KEY||window.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE"))return "The Supabase anon/public key is still a placeholder in supabase-config.js.";
  return "";
}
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
const requestTimeout = (promise, ms=9000) => new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error("Request timed out")),ms);Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});
async function fetchJsonRetry(url,{attempts=3,timeoutMs=12000}={}){
 let lastError;
 for(let attempt=0;attempt<attempts;attempt++){
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{const response=await fetch(url,{signal:controller.signal,headers:{Accept:"application/vnd.api+json, application/json"}});
   if(response.status===429||response.status>=500){const retryAfter=Number(response.headers.get("retry-after"))||0;throw Object.assign(new Error(`Catalog returned ${response.status}`),{retryable:true,retryAfter});}
   if(!response.ok)throw new Error(`Catalog request failed (${response.status})`);
   const data=await response.json();if(!data||!Array.isArray(data.data))throw new Error("Catalog returned an unexpected response");return data;
  }catch(error){lastError=error;const retryable=error.name==="AbortError"||error instanceof TypeError||error.retryable;if(!retryable||attempt===attempts-1)break;const wait=Math.max(error.retryAfter?error.retryAfter*1000:0,350*Math.pow(2,attempt));await new Promise(resolve=>setTimeout(resolve,wait));}
  finally{clearTimeout(timer);}
 }
 throw lastError||new Error("Catalog request failed");
}
const shelfCacheKey=key=>`anisaga-shelf:${key}`;
function readShelfCache(key){try{const saved=JSON.parse(localStorage.getItem(shelfCacheKey(key))||"null");return Array.isArray(saved?.items)?saved.items:[];}catch{return [];}}
function writeShelfCache(key,items){try{localStorage.setItem(shelfCacheKey(key),JSON.stringify({savedAt:Date.now(),items}));}catch(e){console.info("Local catalog cache is full",e);}}
function mapKitsuRecord(item,included=[],selectedMedia=state.media){
  const type=selectedMedia==="ANIME"?"anime":"manga";
  const categoryIds=new Set((item.relationships?.categories?.data||[]).map(x=>String(x.id)));
  const categories=(included||[]).filter(x=>x.type==="categories"&&categoryIds.has(String(x.id))).map(x=>x.attributes?.title||x.attributes?.slug).filter(Boolean);
  const attrs=item.attributes||{};
  return {id:`kitsu-${item.id}`,kitsuId:item.id,type:selectedMedia==="ANIME"?"ANIME":"MANGA",title:{english:attrs.titles?.en||attrs.canonicalTitle,romaji:attrs.canonicalTitle},averageScore:attrs.averageRating?Number(attrs.averageRating):null,popularity:Number(attrs.userCount)||0,ratingCount:Number(attrs.ratingFrequencies?Object.values(attrs.ratingFrequencies).reduce((a,b)=>a+Number(b||0),0):0),episodes:attrs.episodeCount,chapters:attrs.chapterCount,volumes:attrs.volumeCount,startDate:{year:Number((attrs.startDate||"").slice(0,4))||null},format:attrs.subtype,description:attrs.synopsis||"",posterImage:attrs.posterImage,coverImage:null,siteUrl:`https://kitsu.io/${type}/${item.id}`,genres:categories,tags:[],studios:{nodes:[]},staff:{edges:[]},source:"Kitsu",provider:"Kitsu"};
}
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
function mediaLabel(value = state.media) { return ({ANIME:"Anime",MANHWA:"Manhwa",MANGA:"Manga",LIGHT_NOVEL:"Light & Web Novels"})[value] || "Anime"; }
async function gql(query, variables = {}) {
  if(!anilistAllowed()) throw new Error("AniList integration is disabled until written permission is obtained for this tracker service.");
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
 if(selectedMedia==="LIGHT_NOVEL")return [];
 const type=selectedMedia==="ANIME"?"anime":"manga";
 const url=`${KITSU}/${type}?filter[text]=${encodeURIComponent(term)}&include=categories&page[limit]=20&sort=-userCount`;
 const json=await fetchJsonRetry(url);
 return (json.data||[]).map(item=>mapKitsuRecord(item,json.included||[],selectedMedia));
}
async function getKitsuShelf(selectedMedia=state.media,sort="-userCount",status=""){
 if(selectedMedia==="LIGHT_NOVEL")return [];
 const type=selectedMedia==="ANIME"?"anime":"manga";
 const statusFilter=status==="RELEASING"?"&filter[status]=current":status==="NOT_YET_RELEASED"?"&filter[status]=upcoming":"";
 const url=`${KITSU}/${type}?include=categories&page[limit]=24&sort=${encodeURIComponent(sort)}${statusFilter}`;
 const json=await fetchJsonRetry(url);
 return (json.data||[]).map(item=>mapKitsuRecord(item,json.included||[],selectedMedia));
}
function normalizeTenraiItem(d,selectedMedia){
  const isAnime=selectedMedia==="ANIME";
  const sourceRaw=String(d.source||"").toUpperCase().replaceAll(" ","_").replaceAll("-","_");
  const genres=(d.genres||[]).map(x=>x.name).filter(Boolean);
  const tags=[...(d.themes||[]),...(d.demographics||[])].map(x=>({name:x.name,rank:100,category:"theme"})).filter(x=>x.name);
  return {id:`mal-${d.mal_id}`,malId:d.mal_id,type:isAnime?"ANIME":"MANGA",title:{english:d.title_english||d.title,romaji:d.title,native:d.title_japanese},averageScore:d.score?Math.round(d.score*10):null,ratingCount:d.scored_by||0,popularity:d.members||0,episodes:d.episodes,chapters:d.chapters,volumes:d.volumes,duration:Number(String(d.duration||"").match(/[0-9]+/)?.[0])||null,startDate:{year:d.year||Number((d.aired?.from||d.published?.from||"").slice(0,4))||null},format:d.type,status:d.status?.toUpperCase().replaceAll(" ","_")||"UNKNOWN",description:d.synopsis||"",coverImage:{large:d.images?.webp?.large_image_url||d.images?.jpg?.large_image_url||d.images?.jpg?.image_url||""},bannerImage:"",siteUrl:d.url,genres,tags,studios:{nodes:(d.studios||[]).map(x=>({id:x.mal_id,name:x.name}))},staff:{edges:[]},source:sourceRaw,provider:"MyAnimeList via Tenrai",season:d.season?.toUpperCase()||null,seasonYear:d.year||null,isAdult:/R\+|RX|HENTAI/i.test(d.rating||"")};
}
async function fetchTenrai(path){
  if(!tenraiAllowed())throw new Error("MyAnimeList catalog access is waiting for parent/guardian review and acceptance of Tenrai's terms.");
  const response=await fetch(`${TENRAI}${path}`);
  if(!response.ok)throw new Error(`Tenrai API unavailable (${response.status})`);
  return response.json();
}
async function getTenraiShelf(selectedMedia=state.media,config={}){
  const kind=selectedMedia==="ANIME"?"anime":"manga";
  let path;
  if(kind==="anime"){
    const order=config.order||"members";
    const status=config.status?`&status=${config.status}`:"";
    path=`/${kind}?limit=24&order_by=${order}&sort=desc${status}&sfw-strict=true`;
  }else{
    const type=selectedMedia==="MANHWA"?"&type=manhwa":selectedMedia==="LIGHT_NOVEL"?"&type=lightnovel,novel":"";
    path=`/${kind}?limit=24&order_by=members&sort=desc${type}`;
  }
  const json=await fetchTenrai(path);
  return (json.data||[]).map(item=>normalizeTenraiItem(item,selectedMedia));
}
async function searchTenrai(term,selectedMedia=state.media){
  if(!term||!term.trim())return [];
  const kind=selectedMedia==="ANIME"?"anime":"manga";
  const type=selectedMedia==="MANHWA"?"&type=manhwa":selectedMedia==="LIGHT_NOVEL"?"&type=lightnovel,novel":"";
  const json=await fetchTenrai(`/${kind}?q=${encodeURIComponent(term)}&limit=20${type}`);
  return (json.data||[]).map(item=>normalizeTenraiItem(item,selectedMedia));
}
async function getTenraiById(id,selectedMedia=state.media){
  try{const kind=selectedMedia==="ANIME"?"anime":"manga";const json=await fetchTenrai(`/${kind}/${encodeURIComponent(id)}/full`);return normalizeTenraiItem(json.data,selectedMedia);}catch{return null;}
}
async function getTenraiStatistics(malId,selectedMedia=state.media){
  const kind=selectedMedia==="ANIME"?"anime":"manga";
  return await fetchTenrai(`/${kind}/${encodeURIComponent(malId)}/statistics`);
}
function titleKey(item) { return cleanTitle(item).normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
async function findTitles(term, selectedMedia = state.media) {
  const jobs = [
    searchAniList(term, selectedMedia).catch(() => []),
    getKitsu(term, selectedMedia).catch(() => []),
    searchTenrai(term, selectedMedia).catch(() => [])
  ];
  const settled = await Promise.allSettled(jobs);
  const merged = new Map();
  for (const result of settled) if (result.status === "fulfilled") for (const item of result.value || []) {
    const key = titleKey(item);
    if (!key) continue;
    const existing = merged.get(key);
    if (!existing) merged.set(key, item);
    else merged.set(key, {...item,...existing, externalIds:{...(item.externalIds||{}),...(existing.externalIds||{})}, dataSources:[...new Set([...(existing.dataSources||[existing.source||"AniList"]),item.source||"Catalog"])]});
  }
  return [...merged.values()];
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

const CATALOG_DB="anisaga-catalog";
const shelfMemoryCache=new Map();
const shelfRequestCache=new Map();
let rankingsRequestId = 0;
async function loadRankings() {
 const requestId=++rankingsRequestId,selectedMedia=state.media,host=$("#rankingSections");
 const configs=[
  {title:"Trending this week",sort:"-userCount",fallbackOrder:"members"},
  {title:selectedMedia==="ANIME"?"Currently airing anime":"Currently publishing",sort:"-startDate",fallbackOrder:"members",status:"RELEASING"},
  {title:"Upcoming releases",sort:"-startDate",fallbackOrder:"members",status:"NOT_YET_RELEASED"},
  {title:"Highest rated",sort:"-averageRating",fallbackOrder:"score"},
  {title:"Most popular",sort:"-userCount",fallbackOrder:"members"}
 ];
 host.innerHTML=configs.map(c=>`<section class="ranking-block bento-tile"><div class="ranking-head"><h2>${escapeHTML(c.title)}</h2><button class="text-button view-all" data-config="${configs.indexOf(c)}">View all →</button></div><div class="horizontal-row"><div class="loading" role="status">Loading ${escapeHTML(c.title.toLowerCase())}…</div></div></section>`).join("");
 [...host.querySelectorAll(".view-all")].forEach(button=>button.addEventListener("click",()=>{state.filters.sort=button.dataset.config==="3"?"Score":button.dataset.config==="0"?"Trending":"Popular";save("af-filters",state.filters);openPage("recommendations");}));
 const loadOne=async(config,index)=>{
  const cacheKey=`${selectedMedia}:${config.sort}:${config.status||"all"}`;
  const row=host.children[index]?.querySelector(".horizontal-row");
  let cached=shelfMemoryCache.get(cacheKey)||readShelfCache(cacheKey);
  if(cached.length){shelfMemoryCache.set(cacheKey,cached);if(row){row.innerHTML=cached.map(card).join("");bindCards(host.children[index]);}}
  let shelf=[],providerErrors=[];
  if(anilistAllowed()){try{const query=`query($type:MediaType,$sort:[MediaSort],$status:MediaStatus,$format:MediaFormat,$country:CountryCode){Page(perPage:18){media(type:$type,sort:$sort,status:$status,format:$format,countryOfOrigin:$country,isAdult:false){${MEDIA_FIELDS}}}}`;const data=await requestTimeout(gql(query,{type:mediaType(selectedMedia),sort:index===3?["SCORE_DESC"]:index===0?["TRENDING_DESC"]:["POPULARITY_DESC"],status:config.status,format:mediaFormat(selectedMedia),country:mediaCountry(selectedMedia)}),12000);shelf=data.Page.media||[];}catch(e){providerErrors.push(e.message);}}
  if(!shelf.length&&tenraiAllowed()){try{shelf=await requestTimeout(getTenraiShelf(selectedMedia,{order:config.fallbackOrder,status:config.status==="RELEASING"?"airing":config.status==="NOT_YET_RELEASED"?"upcoming":undefined}),12000);}catch(e){providerErrors.push(e.message);}}
  if(!shelf.length&&selectedMedia!=="LIGHT_NOVEL"){try{const requestKey=`${selectedMedia}:${config.sort}:${config.status||"all"}`;if(!shelfRequestCache.has(requestKey))shelfRequestCache.set(requestKey,getKitsuShelf(selectedMedia,config.sort,config.status));shelf=await requestTimeout(shelfRequestCache.get(requestKey),39000); }catch(e){providerErrors.push(e.message);shelfRequestCache.delete(cacheKey);}}
  if(requestId!==rankingsRequestId)return;
  if(shelf.length){shelfMemoryCache.set(cacheKey,shelf);writeShelfCache(cacheKey,shelf);if(row){row.innerHTML=shelf.map(card).join("");bindCards(host.children[index]);}}
  else if(row&&!cached.length){const msg=selectedMedia==="LIGHT_NOVEL"?"Light novels and web novels are grouped here. A permitted novel catalog connection is not configured yet.":providerErrors.length?"The catalog could not be reached after automatic retries. Check your connection or try again later.":"The catalog responded, but no titles matched this collection.";row.innerHTML=`<div class="empty-state collection-empty"><strong>${escapeHTML(msg)}</strong><button class="text-button retry-collection" type="button">Retry collection</button></div>`;row.querySelector(".retry-collection")?.addEventListener("click",()=>{shelfRequestCache.delete(cacheKey);loadRankings();});}
 };
 await Promise.all(configs.map(loadOne));
 if(requestId!==rankingsRequestId)return;
 const status=$("#catalogStatus");if(status)status.textContent=selectedMedia==="LIGHT_NOVEL"?"Light novels and web novels are selected; permitted novel catalog connections determine coverage.":`Showing ${mediaLabel(selectedMedia)} collections. Recent results are cached on this device when available.`;
}
async function getKitsuById(id,selectedMedia=state.media) {
  try {
    const type = selectedMedia === "ANIME" ? "anime" : "manga";
    const response = await requestTimeout(fetch(`${KITSU}/${type}/${id}?include=categories`),9000);
    const json = await response.json();
    const item = json.data;
    if (!item) return null;
    return mapKitsuRecord(item,json.included||[],selectedMedia);
  } catch { return null; }
}
async function getMALById(id,selectedMedia=state.media){return getTenraiById(id,selectedMedia);}

function medianFromMALDistribution(scores){
  const rows=(scores||[]).map(row=>({score:Number(row.score),votes:Number(row.votes)||0})).filter(row=>row.score>=1&&row.score<=10&&row.votes>0).sort((a,b)=>a.score-b.score);
  const total=rows.reduce((sum,row)=>sum+row.votes,0);if(!total)return null;
  const positions=total%2?[Math.floor(total/2)]:[total/2-1,total/2];
  const values=positions.map(position=>{let cumulative=0;for(const row of rows){cumulative+=row.votes;if(position<cumulative)return row.score;}return null;});
  return values.every(value=>value!==null)?values.reduce((a,b)=>a+b,0)/values.length:null;
}
async function getMALRatingForTitle(item){
  try{
    let malId=item.malId;
    const selectedMedia=item.type==="ANIME"?"ANIME":state.media;
    if(!malId){const matches=await searchTenrai(cleanTitle(item),selectedMedia);const key=titleKey(item);const match=matches.find(x=>titleKey(x)===key)||matches[0];malId=match?.malId;}
    if(!malId)return null;
    const kind=selectedMedia==="ANIME"?"anime":"manga";
    const [statsResult,detailResult]=await Promise.allSettled([getTenraiStatistics(malId,selectedMedia),fetchTenrai(`/${kind}/${malId}`)]);
    const stats=statsResult.status==="fulfilled"?statsResult.value.data||{}:{};
    const detail=detailResult.status==="fulfilled"?detailResult.value.data||{}:{};
    return {mean:detail.score?Number(detail.score):null,median:medianFromMALDistribution(stats.scores),votes:Number(stats.total||detail.scored_by||0),url:detail.url||`https://myanimelist.net/${kind}/${malId}`};
  }catch{return null;}
}
async function getKitsuRatingForTitle(item){
  if((item.type||state.media)==="LIGHT_NOVEL")return null;
  try{const matches=await getKitsu(cleanTitle(item),item.type==="ANIME"?"ANIME":state.media);const key=titleKey(item);const match=matches.find(x=>titleKey(x)===key)||matches[0];return match?{average:Number(match.averageScore)||null,votes:Number(match.popularity)||0,url:match.siteUrl||"https://kitsu.app/"}:null;}catch{return null;}
}
async function loadExternalRatings(item){
  const host=$("#externalRatings");if(!host)return;
  host.innerHTML='<div class="muted small">Loading ratings from the other platforms…</div>';
  const [malResult,kitsuResult]=await Promise.allSettled([getMALRatingForTitle(item),getKitsuRatingForTitle(item)]);
  const mal=malResult.status==="fulfilled"?malResult.value:null,kitsu=kitsuResult.status==="fulfilled"?kitsuResult.value:null;
  const ani=Number(item.averageScore??item.meanScore??0);
  const anilistAvailable=anilistAllowed()&&ani>0&&typeof item.id==="number";
  host.innerHTML=`<div class="rating-source-grid">
    <div class="rating-source"><span class="rating-provider">MyAnimeList · Median</span><button type="button" class="mal-median-toggle" id="malMedianToggle" aria-expanded="false">${mal?.median!==null&&mal?.median!==undefined?mal.median.toFixed(2)+" / 10":"Not available"} <span>⌄</span></button><span class="rating-votes">${mal?.votes?mal.votes.toLocaleString()+" ratings":"Vote count unavailable"}</span><div class="mal-mean hidden" id="malMeanValue">Mean: ${mal?.mean!==null&&mal?.mean!==undefined?mal.mean.toFixed(2)+" / 10":"Not available"}</div>${mal?.url?`<a href="${escapeHTML(mal.url)}" target="_blank" rel="noopener">Open MAL ↗</a>`:""}</div>
    <div class="rating-source"><span class="rating-provider">AniList · Average</span><strong>${anilistAvailable?(ani/10).toFixed(2)+" / 10":"Not available"}</strong><span class="rating-votes">${item.popularity?Number(item.popularity).toLocaleString()+" popularity":""}</span><a href="https://anilist.co/" target="_blank" rel="noopener">Open source ↗</a></div>
    <div class="rating-source"><span class="rating-provider">Kitsu · Average</span><strong>${kitsu?.average?(kitsu.average/10).toFixed(2)+" / 10":"Not available"}</strong><span class="rating-votes">${kitsu?.votes?kitsu.votes.toLocaleString()+" users":"Vote count unavailable"}</span>${kitsu?.url?`<a href="${escapeHTML(kitsu.url)}" target="_blank" rel="noopener">Open Kitsu ↗</a>`:""}</div>
  </div>`;
  const toggle=$("#malMedianToggle");if(toggle)toggle.onclick=()=>{const mean=$("#malMeanValue"),open=mean.classList.toggle("hidden");toggle.setAttribute("aria-expanded",String(!open));toggle.querySelector("span").textContent=open?"⌄":"⌃";};
}
async function openDetail(id) {
  let item = null;
  const savedMedia=state.list.find(entry=>String(entry.id)===String(id))?.media||state.media;
  if (String(id).startsWith("trace-")) {const traceItem=traceFinderCache.get(String(id));if(traceItem){const matches=await findTitles(cleanTitle(traceItem),"ANIME");item=matches[0]||traceItem;}}
  else if (String(id).startsWith("kitsu-")) item = await getKitsuById(String(id).replace("kitsu-",""),savedMedia);
  else if(String(id).startsWith("mal-")) item = await getMALById(String(id).replace("mal-",""),savedMedia);
  else {
    item=await getTenraiById(Number(id),savedMedia);
    if(!item&&anilistAllowed()){
      const query = `query($id:Int){Media(id:$id){${MEDIA_FIELDS} externalLinks {site url} streamingEpisodes {title thumbnail url site}}}`;
      try { item = (await gql(query,{id:Number(id)})).Media; } catch {}
    }
    if(!item){toast("Title details are unavailable from the connected catalog sources");return;}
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
  $("#detailContent").innerHTML = `<div class="detail-cover" style="background-image:url('${escapeHTML(item.bannerImage || image)}')"></div><div class="detail-inner"><div class="detail-top"><img class="detail-poster" src="${escapeHTML(image)}" alt=""><div class="detail-title"><h2>${escapeHTML(title)}</h2><div class="muted small">${escapeHTML(item.title?.romaji || "")} · ${yearOf(item)} · ${escapeHTML(item.format || "")}</div><div class="detail-meta"><span class="meta-tag">★ ${scoreOf(item)?Math.round(Number(scoreOf(item))):"N/A"}</span><span class="meta-tag">${count || "?"} ${countLabel}</span><span class="meta-tag">${escapeHTML(item.status || "Unknown status")}</span><span class="meta-tag">Demographic: ${escapeHTML(demographic)}</span><span class="meta-tag">Rating: ${escapeHTML(rating)}</span><span class="meta-tag">Release: ${escapeHTML(releaseSeasonLabel(item))}</span></div></div><button class="icon-button detail-close" id="detailClose" aria-label="Close details">×</button></div><p class="detail-description">${escapeHTML(description || "No description available.")}</p><h3 class="detail-section-title">Ratings across platforms</h3><div id="externalRatings" class="external-ratings"><div class="muted small">Loading platform ratings…</div></div><div class="detail-meta">${(item.genres || []).map(genre=>`<span class="meta-tag">${escapeHTML(genre)}</span>`).join("")}${tags.map(tag=>`<span class="meta-tag">${escapeHTML(tag)}</span>`).join("")}</div><div class="muted small" style="margin-top:10px">${studios?`Studio: ${escapeHTML(studios)}`:""}</div><div class="detail-actions"><button class="primary-button" id="addToList">＋ Add to my list</button><a class="secondary-button" target="_blank" rel="noopener" href="${escapeHTML(item.siteUrl || "https://anilist.co/")}">Open source ↗</a></div><h3 class="detail-section-title">Your progress</h3><div class="progress-controls"><label>Status<select id="detailStatus"><option value="PLANNING">Plan to watch / read</option><option value="CURRENT">Watching / Reading</option><option value="COMPLETED">Completed</option><option value="PAUSED">Paused</option><option value="DROPPED">Dropped</option></select></label><label>${isAnime?"Episodes watched":"Chapters read"}<input id="detailProgress" type="number" min="0" max="${count||99999}" value="${savedEntry?.progress||0}"></label><button id="saveProgressButton" class="secondary-button">Save progress</button></div><h3 class="detail-section-title">Where to watch / official links</h3><div class="detail-actions">${external.length?external.map(link=>`<a class="secondary-button" target="_blank" rel="noopener" href="${escapeHTML(link.url)}">${escapeHTML(link.site)} ↗</a>`).join(""):`<span class="muted small">No official viewing links are listed by the catalog.</span>`}</div><h3 class="detail-section-title">${isMovie?"Runtime":"Episodes / Chapters"} <span class="muted small">· ${count ? (isMovie ? `${count} minutes` : `${count} total`) : "Unknown"}</span></h3><div class="episode-list">${entries}</div></div>`;
  $("#detailDialog").showModal();
  loadExternalRatings(item);
  $("#detailClose").onclick = () => $("#detailDialog").close();
  $("#addToList").onclick = () => addListItem(item,true);
  if(savedEntry){$("#detailStatus").value=savedEntry.status||"PLANNING";}
  $("#saveProgressButton").onclick=()=>{let entry=state.list.find(row=>String(row.id)===String(item.id));if(!entry){addListItem(item,false);entry=state.list.find(row=>String(row.id)===String(item.id));}entry.status=$("#detailStatus").value;entry.progress=Math.max(0,Number($("#detailProgress").value)||0);entry.total=count||null;entry.media=item.type||state.media;save("af-list",state.list);renderMyList();toast("Progress saved");};
}
function addListItem(item, closeDialog = false) {
  const key = String(item.id);
  if (state.list.some(entry => String(entry.id) === key)) { toast("Already in your list"); return; }
  state.list.push({id:item.id,malId:item.malId||null,title:cleanTitle(item),image:imageOf(item),media:item.type||state.media,status:"PLANNING",progress:0,total:item.type==="ANIME"?item.episodes:(item.chapters||null),score:scoreOf(item),url:item.siteUrl||"",genres:item.genres||[],tags:item.tags||[],description:item.description||"",format:item.format||"",year:yearOf(item),updatedAt:Date.now()});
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

async function importByUsername(){const service=$("#importService").value,username=$("#importUsername").value.trim(),status=$("#importStatus");if(!username){status.textContent="Enter a username first.";return;}status.textContent="Loading public list…";try{let items=[];if(service==="ANILIST"){const q=`query($name:String,$type:MediaType){MediaListCollection(userName:$name,type:$type){lists{entries{status progress score media{id type format status episodes chapters seasonYear startDate{year} averageScore title{english romaji} coverImage{large} siteUrl}}}}}`;const data=await gql(q,{name:username,type:mediaType(state.media)});items=(data.MediaListCollection?.lists||[]).flatMap(x=>x.entries||[]).map(e=>({id:e.media.id,title:e.media.title.english||e.media.title.romaji,image:e.media.coverImage?.large||"",media:e.media.type||"ANIME",status:e.status||"PLANNING",progress:e.progress||0,total:e.media.episodes||e.media.chapters||null,score:e.score||null,url:e.media.siteUrl||""}));}else if(service==="KITSU"){const r=await fetch(`${KITSU}/users?filter[name]=${encodeURIComponent(username)}`);const j=await r.json();const user=j.data?.[0];if(!user)throw new Error("Kitsu user not found");const lr=await fetch(`${KITSU}/library-entries?filter[userId]=${user.id}&include=media&page[limit]=500`);const lj=await lr.json();const mediaMap=new Map((lj.included||[]).map(x=>[x.id,x]));items=(lj.data||[]).map(e=>{const m=mediaMap.get(e.relationships?.media?.data?.id);if(!m)return null;return{id:`kitsu-${m.id}`,title:m.attributes?.canonicalTitle||"Untitled",image:m.attributes?.posterImage?.small||"",media:m.type==="anime"?"ANIME":"MANGA",status:String(e.attributes?.status||"planning").toUpperCase()==="CURRENT"?"CURRENT":"PLANNING",progress:e.attributes?.progress||0,total:m.attributes?.episodeCount||m.attributes?.chapterCount||null};}).filter(Boolean);}else{throw new Error("MyAnimeList list import needs the official MAL account authorization flow. The Tenrai catalog API is read-only and cannot import a user's personal list.");}let merged=[...state.list];for(const item of items){const idx=merged.findIndex(x=>String(x.id)===String(item.id));if(idx<0)merged.push(item);else merged[idx]={...merged[idx],...item};}state.list=merged;save("af-list",merged);renderMyList();status.textContent=`Imported ${items.length} entries from ${service}.`;toast("List import complete");}catch(e){status.textContent=e.message||"Import failed. Check the username and try again.";}}
async function refreshAuth(){
  if(!supabaseClient){$("#authStatus").textContent=supabaseConfigProblem()||"Supabase is not connected.";$("#signInButton").classList.remove("hidden");$("#signOutButton").classList.add("hidden");return;}
  try{
    const user=await currentUser();
    $("#authStatus").textContent=user?`Signed in as ${user.email}`:"You are browsing as a guest. Sign in to sync your list and progress.";
    $("#signInButton").classList.toggle("hidden",!!user);$("#signOutButton").classList.toggle("hidden",!user);
    if(user){const {data,error}=await supabaseClient.from("anime_user_data").select("data").eq("user_id",user.id).maybeSingle();if(error)throw error;const profile=data?.data?.profile||{};$("#profileDisplayName").value=profile.displayName||user.user_metadata?.display_name||"";$("#profileBio").value=profile.bio||"";}
  }catch(error){console.error("Auth status error",error);$("#authStatus").textContent="Could not verify your sign-in session. Check your Supabase Auth configuration.";}
}
async function syncAccount(){const user=await currentUser();if(!user){toast("Sign in first");return;}if(!supabaseClient){toast("Configure Supabase first");return;}try{const payload={list:state.list,tags:state.tags,titlePrefs:state.titlePrefs,filters:state.filters,filterPrefs:state.filterPrefs};const {data:existing}=await supabaseClient.from("anime_user_data").select("data").eq("user_id",user.id).maybeSingle();payload.profile=existing?.data?.profile||{};const {error}=await supabaseClient.from("anime_user_data").upsert({user_id:user.id,data:payload,updated_at:new Date().toISOString()},{onConflict:"user_id"});if(error)throw error;toast("Account data synced");}catch(e){console.error(e);toast("Sync failed. Check the Supabase table and row-level security policies.");}}
async function loadAccountData(){const user=await currentUser();if(!user||!supabaseClient)return;try{const {data,error}=await supabaseClient.from("anime_user_data").select("data").eq("user_id",user.id).maybeSingle();if(error)throw error;const d=data?.data||{};if(Array.isArray(d.list)){state.list=d.list;localStorage.setItem("af-list",JSON.stringify(state.list));}for(const key of ["tags","titlePrefs","filters","filterPrefs"]){if(d[key]&&typeof d[key]==="object"){state[key]=d[key];localStorage.setItem(({tags:"af-tags",titlePrefs:"af-title-prefs",filters:"af-filters",filterPrefs:"af-filter-prefs"})[key],JSON.stringify(d[key]));}}renderMyList();renderFilters();}catch(e){console.error(e);toast("Could not load account data");}}
let authMode="signin";
function setAuthMode(mode){authMode=mode;const creating=mode==="signup";$("#authHeading").textContent=creating?"Create account":"Sign in";$("#authSubmitButton").textContent=creating?"Create account":"Sign in";$("#authModeButton").textContent=creating?"I already have an account":"Create account";$("#authConfirmLabel").classList.toggle("hidden",!creating);$("#authConfirmPassword").classList.toggle("hidden",!creating);$("#resetPasswordButton").classList.toggle("hidden",creating);$("#authPassword").autocomplete=creating?"new-password":"current-password";$("#authFormStatus").textContent="";}
function signInOrCreate(){setAuthMode("signin");$("#authDialog").showModal();if(!supabaseClient){$("#authFormStatus").textContent=(supabaseConfigProblem()||"Supabase is not connected.")+" Then check Supabase Auth → URL Configuration and Email provider settings.";}}
async function submitAuth(event){event.preventDefault();const status=$("#authFormStatus"),button=$("#authSubmitButton"),email=$("#authEmail").value.trim(),password=$("#authPassword").value; if(!supabaseClient){status.textContent="Supabase is not configured. Replace the placeholders in supabase-config.js with your Project URL and anon/public key.";return;}if(!email||password.length<6){status.textContent="Enter a valid email and a password with at least 6 characters.";return;}if(authMode==="signup"&&password!==$("#authConfirmPassword").value){status.textContent="The passwords do not match.";return;}button.disabled=true;button.textContent=authMode==="signup"?"Creating…":"Signing in…";status.textContent="";try{let result;if(authMode==="signup"){result=await supabaseClient.auth.signUp({email,password,options:{emailRedirectTo:window.location.href.split("?")[0].split("#")[0]}});}else{result=await supabaseClient.auth.signInWithPassword({email,password});}if(result.error)throw result.error;if(authMode==="signup"&&!result.data.session){status.textContent="Account created. Check your email for the confirmation link, then return here to sign in. If no email arrives, check Supabase Auth email settings.";return;}await refreshAuth();await loadAccountData();$("#authDialog").close();toast(authMode==="signup"?"Account created":"Signed in");}catch(error){console.error("Authentication error",error);status.textContent=error.message||"Authentication failed. Check Supabase Auth settings and try again.";}finally{button.disabled=false;button.textContent=authMode==="signup"?"Create account":"Sign in";}}
async function sendPasswordReset(){if(!supabaseClient){$("#authFormStatus").textContent=supabaseConfigProblem()||"Supabase is not connected.";return;}const email=$("#authEmail").value.trim(),status=$("#authFormStatus");if(!email){status.textContent="Enter your email address first.";return;}try{const {error}=await supabaseClient.auth.resetPasswordForEmail(email,{redirectTo:window.location.href.split("?")[0].split("#")[0]});if(error)throw error;status.textContent="If the email is registered, a password-reset link will be sent.";}catch(error){status.textContent=error.message||"Password reset could not be requested.";}}
async function saveProfile(){const user=await currentUser();if(!user){toast("Sign in first");return;}const {data:existing}=await supabaseClient.from("anime_user_data").select("data").eq("user_id",user.id).maybeSingle();const payload=existing?.data||{};payload.profile={displayName:$("#profileDisplayName").value.trim().slice(0,40),bio:$("#profileBio").value.trim().slice(0,280)};const {error}=await supabaseClient.from("anime_user_data").upsert({user_id:user.id,data:payload,updated_at:new Date().toISOString()},{onConflict:"user_id"});$("#profileStatus").textContent=error?"Profile could not be saved.":"Profile saved.";if(error)console.error(error);}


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
 const score=`<div class="filter-field"><label for="minScore">Minimum score (0–100)</label><input id="minScore" type="number" min="0" max="100" placeholder="Any" value="${val("minScore")}"></div>`;
 const popularity=`<div class="filter-field"><label>Popularity range</label><div class="range-fields"><input id="popularityMin" type="number" min="0" placeholder="Min" value="${val("popularityMin")}"><span>–</span><input id="popularityMax" type="number" min="0" placeholder="Max" value="${val("popularityMax")}"></div></div>`;
 const minRatings=`<div class="filter-field"><label for="minRatings">Minimum rating votes</label><select id="minRatings"><option value="">Any</option><option value="100">100+</option><option value="500">500+</option><option value="1000">1,000+</option><option value="5000">5,000+</option></select></div>`;
 const rating=tile("ratingChoice","Content rating",["Safe","Mature"]);
 const release=tile("releaseChoice","Status",["RELEASING","FINISHED","NOT_YET_RELEASED","HIATUS"]);
 const source=tile("source","Source",["MANGA","NOVEL","ORIGINAL","LIGHT_NOVEL"]);
 const community=tile("community","Community match",["Any","Research-supported","High-confidence research"]);
 const tagOptions=[...new Set(Object.values(TAGS).flat())];
 const tagTile=`<div class="filter-field"><label>Genres, themes & moods · tap 1× Like, 2× Dislike, 3× Neutral</label><div class="tri-options">${tagOptions.map(option=>{const pref=Number(state.filterPrefs[`tag:${option}`]||0);return `<button type="button" class="tri-option pref-${pref}" data-tri-key="tag:${escapeHTML(option)}" data-pref="${pref}"><span class="tri-square">${pref===1?"✓":pref===2?"×":""}</span>${escapeHTML(option)}</button>`;}).join("")}</div></div>`;
 const titleTile=`<div class="filter-field"><label>${mediaLabel()} like / dislike</label><input id="filterTitleSearch" type="search" placeholder="Search ${mediaLabel().toLowerCase()} titles…"><div id="filterTitleResults" class="compact-results"></div></div>`;
 $("#simpleFilters").innerHTML=[tags,sort,year,tile("format","Format",state.media==="ANIME"?["TV","TV_SHORT","MOVIE","SPECIAL","OVA","ONA"]:["MANGA","NOVEL","ONE_SHOT"]),score,popularity,rating,length,release,source,community,minRatings].join("");
 $("#advancedFilters").innerHTML=tagTile+titleTile;
 const sortEl=$("#rec-sort");sortEl.value=state.filters.sort||"Popular";
 sortEl.onchange=()=>{state.filters.sort=sortEl.value;save("af-filters",state.filters);};
 ["yearFrom","yearTo","lengthMin","lengthMax","popularityMin","popularityMax","minScore"].forEach(id=>{const el=$("#"+id);el.onchange=()=>{state.filters[id]=el.value===""?"":Number(el.value);save("af-filters",state.filters);};});
 ["format","ratingChoice","releaseChoice","source","community","minRatings"].forEach(key=>{const el=$("#rec-"+key);el.value=state.filters[key]||"";el.onchange=()=>{state.filters[key]=el.value;save("af-filters",state.filters);};});
 $$('[data-tri-key]').forEach(btn=>btn.onclick=()=>{const key=btn.dataset.triKey,next=(Number(btn.dataset.pref)+1)%3;state.filterPrefs[key]=next;save("af-filter-prefs",state.filterPrefs);btn.dataset.pref=String(next);btn.className=`tri-option pref-${next}`;btn.querySelector(".tri-square").textContent=next===1?"✓":next===2?"×":"";});
 $("#openTags").onclick=()=>$("#filtersDialog").showModal();
 liveSearch($("#filterTitleSearch"),searchFilterTitles);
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
 try{const base=supabaseClient.from("anime_similarity").select("title_a_id,title_b_id,media_type,similarity_score,reasons,source_name,source_url,confidence");
  const [a,b]=await Promise.all([base.in("title_a_id",seedIds).limit(500),supabaseClient.from("anime_similarity").select("title_a_id,title_b_id,media_type,similarity_score,reasons,source_name,source_url,confidence").in("title_b_id",seedIds).limit(500)]);
  if(a.error)throw a.error;if(b.error)throw b.error;const seen=new Set();return [...(a.data||[]),...(b.data||[])].filter(row=>{if(row.media_type&&row.media_type!==state.media)return false;const key=[row.title_a_id,row.title_b_id,row.source_name].join("|");if(seen.has(key))return false;seen.add(key);return true;});
 }catch(e){console.info("Community similarity table is not configured yet",e);return [];}
}
async function getSimilaritySeeds(){
 const liked=Object.entries(state.titlePrefs).filter(([,pref])=>Number(pref)===1).map(([id])=>Number(id)).filter(Number.isInteger).filter(id=>id>0);
 const fromList=state.list.map(item=>Number(item.id)).filter(Number.isInteger).filter(id=>id>0);
 const localSeeds=state.list.filter(item=>item&&item.title&&(item.genres||item.tags||item.description)).slice(0,12);
 const explicitlyLiked=state.list.filter(item=>Number(state.titlePrefs[String(item.id)])===1&&item?.title&&(item.genres||item.tags||item.description));
 for(const seed of explicitlyLiked)if(!localSeeds.some(x=>String(x.id)===String(seed.id)))localSeeds.unshift(seed);
 const ids=[...new Set([...liked,...fromList])].slice(0,12);
 if(!ids.length||!anilistAllowed())return localSeeds;
 try{const data=await gql(`query($ids:[Int]){Page(perPage:12){media(id_in:$ids){${MEDIA_FIELDS}}}}`,{ids});return [...(data.Page.media||[]),...localSeeds].slice(0,12);}catch{return localSeeds;}
}
async function makeRecommendations(){
 const host=$("#recommendationResults");host.innerHTML='<div class="loading">Finding titles that match your taste…</div>';const countEl=$("#recommendationCount");if(countEl)countEl.textContent="Finding matches…";
 const sort=state.filters.sort==="Score"?["SCORE_DESC"]:state.filters.sort==="Trending"?["TRENDING_DESC"]:state.filters.sort==="Recently added"?["START_DATE_DESC"]:["POPULARITY_DESC"];
 const providerTasks=[];
 if(anilistAllowed())providerTasks.push(requestTimeout(searchAniList("",state.media,{sort}),9000));
 if(tenraiAllowed())providerTasks.push(requestTimeout(getTenraiShelf(state.media),9000));
 if(state.media!=="LIGHT_NOVEL")providerTasks.push(getKitsuShelf(state.media).then(items=>{writeShelfCache(`${state.media}:-userCount:all`,items);return items;}));
 const providerResults=await Promise.allSettled(providerTasks);
 let results=[];
 for(const result of providerResults)if(result.status==="fulfilled")results.push(...(result.value||[]));
 const unique=new Map();for(const item of results){const key=titleKey(item);if(!unique.has(key))unique.set(key,item);else{const current=unique.get(key);unique.set(key,{...item,...current,dataSources:[...new Set([...(current.dataSources||[current.source||"AniList"]),item.source||"Catalog"])]});}}
 results=[...unique.values()];
 if(!results.length&&state.media!=="LIGHT_NOVEL"){const cached=readShelfCache(`${state.media}:-userCount:all`);if(cached.length)results=cached;}
 if(!results.length){if(countEl)countEl.textContent="0 titles";host.innerHTML=state.media==="LIGHT_NOVEL"?'<div class="empty-state">Light novels and web novels are grouped together, but no permitted novel catalog is connected yet. Anime and manga providers do not supply reliable coverage for this category.</div>':'<div class="empty-state">No catalog provider could be reached after retries. Check your connection and use Refresh to try again.</div><button class="text-button" type="button" onclick="location.reload()">Reload Anisaga</button>';return;}
 const seeds=await getSimilaritySeeds();const seedIds=seeds.map(x=>String(x.id));const communityRows=await communitySimilarityRows(seedIds);
 const category=document.querySelector(".recommend-category.active")?.dataset.recCategory||"personal";
 const queryText=$("#recommendationSearch")?.value.trim().toLowerCase()||"";
 results=results.map(item=>{
   let points=0;const why=[];
   const prefTags=Object.entries(state.filterPrefs).filter(([k,v])=>k.startsWith("tag:")&&Number(v)===1).map(([k])=>k.slice(4));
   const dislikedTags=Object.entries(state.filterPrefs).filter(([k,v])=>k.startsWith("tag:")&&Number(v)===2).map(([k])=>k.slice(4));
   const itemTags=[...(item.genres||[]),...(item.tags||[]).map(t=>t.name||"")].map(x=>x.toLowerCase());
   if(queryText&&!(`${cleanTitle(item)} ${(item.genres||[]).join(" ")} ${(item.tags||[]).map(t=>t.name||"").join(" ")}`).toLowerCase().includes(queryText))return null;
   prefTags.forEach(tag=>{if(itemTags.includes(tag.toLowerCase())){points+=8;why.push(tag);}});
   dislikedTags.forEach(tag=>{if(itemTags.includes(tag.toLowerCase()))points-=12;});
   if(state.filters.yearFrom||state.filters.yearTo){const y=Number(yearOf(item));if(!y||(state.filters.yearFrom&&y<Number(state.filters.yearFrom))||(state.filters.yearTo&&y>Number(state.filters.yearTo)))return null;}
   if(state.filters.format&&String(item.format||"")!==state.filters.format)return null;
   if(state.filters.releaseChoice&&String(item.status||"")!==state.filters.releaseChoice)return null;
   if(state.filters.ratingChoice==="Safe"&&item.isAdult===true)return null;if(state.filters.ratingChoice==="Mature"&&item.isAdult!==true)return null;
   if(state.filters.source&&String(item.source||"")!==state.filters.source)return null;
   const score=Number(item.averageScore??item.averageRating??item.meanScore??0);
   if(state.filters.minScore!==undefined&&state.filters.minScore!==""&&score<Number(state.filters.minScore))return null;
   const popularity=Number(item.popularity||0);
   if(state.filters.popularityMin!==undefined&&state.filters.popularityMin!==""&&popularity<Number(state.filters.popularityMin))return null;
   if(state.filters.popularityMax!==undefined&&state.filters.popularityMax!==""&&popularity>Number(state.filters.popularityMax))return null;
   if(state.filters.minRatings&&Number(item.ratingCount||0)<Number(state.filters.minRatings))return null;
   const count=item.type==="ANIME"?knownNumber(item.episodes):knownNumber(item.chapters);
   if((state.filters.lengthMin!==undefined&&state.filters.lengthMin!=="")||(state.filters.lengthMax!==undefined&&state.filters.lengthMax!=="")){if(count===null||(state.filters.lengthMin!==""&&state.filters.lengthMin!==undefined&&count<Number(state.filters.lengthMin))||(state.filters.lengthMax!==""&&state.filters.lengthMax!==undefined&&count>Number(state.filters.lengthMax)))return null;}
   const likedSeeds=seeds.map(seed=>({seed,score:similarityBetween(item,seed)})).sort((a,b)=>b.score-a.score);
   const best=likedSeeds[0];if(best&&best.score>=12){points+=best.score*.45;why.push(`similar to ${cleanTitle(best.seed)}`);}
   const community=communityRows.filter(row=>String(row.title_b_id)===String(item.id)||String(row.title_a_id)===String(item.id));
   const communityScore=community.length?Math.max(...community.map(r=>Number(r.similarity_score)||0)):0;
   if(communityScore){points+=communityScore*.35;why.push("supported by a recorded similarity reference");}
   if(state.filters.community==="Research-supported"&&!communityScore)return null;
   if(state.filters.community==="High-confidence research"&&!community.some(r=>Number(r.confidence)>=80))return null;
   if(state.titlePrefs[String(item.id)]===2)return null;
   if(state.titlePrefs[String(item.id)]===1)points+=18;
   return {...item,_preferenceScore:points,_communityScore:communityScore,_whyLiked:why.length?`Why: ${why.slice(0,3).join(" · ")}`:"Matches your selected media type and ranking preferences."};
 }).filter(Boolean);
 if(category==="gems")results=results.filter(x=>Number(x.popularity||0)<15000&&Number(x.averageScore||x.meanScore||0)>=70);
 if(category==="community")results=results.filter(x=>x._communityScore>0);
 if(category==="similar")results=results.filter(x=>x._whyLiked?.includes("similar to"));
 results.sort((a,b)=>b._preferenceScore-a._preferenceScore);
 host.innerHTML=results.length?results.slice(0,24).map(card).join(""):'<div class="empty-state">No matches yet. Add liked titles or broaden your filters.</div>';if(countEl)countEl.textContent=`${Math.min(results.length,24).toLocaleString()} titles`;
 bindCards(host);
}
async function findSimilarTitles(id){
 const host=$("#recommendationResults");host.innerHTML='<div class="loading">Finding titles similar to this one…</div>';
 try{
  let seed=state.list.find(item=>String(item.id)===String(id)&&item.title)?item:null;
  if(!seed&&String(id).startsWith("kitsu-"))seed=await getKitsuById(String(id).replace("kitsu-",""));
  if(!seed&&String(id).startsWith("mal-"))seed=await getMALById(String(id).replace("mal-",""));
  if(!seed&&anilistAllowed()){const data=await gql(`query($id:Int){Media(id:$id){${MEDIA_FIELDS}}}`,{id:Number(id)});seed=data.Media;}
  if(!seed)throw new Error("Title details not available");
  const providers=await Promise.allSettled([getKitsuShelf(seed.type==="ANIME"?"ANIME":state.media),getTenraiShelf(seed.type==="ANIME"?"ANIME":state.media)]);
  const results=providers.filter(x=>x.status==="fulfilled").flatMap(x=>x.value||[]);
  const ranked=results.filter(x=>String(x.id)!==String(id)).map(x=>({...x,_similarity:similarityBetween(x,seed),_whyLiked:`Similar to ${cleanTitle(seed)} by genres, themes and story details.`})).sort((a,b)=>b._similarity-a._similarity).slice(0,24);
  host.innerHTML=ranked.map(x=>`<div class="similarity-score">${x._similarity}% similar</div>${card(x)}`).join("")||'<div class="empty-state">No similar titles found from the available sources.</div>';bindCards(host);$("#recommendationHeading").textContent=`Similar to ${cleanTitle(seed)}`;
 }catch{host.innerHTML='<div class="empty-state">Could not load similar titles right now.</div>';}
}
async function loadCalendar() {
  const host=$("#calendarList");host.innerHTML='<div class="loading">Loading upcoming episodes…</div>';
  try{
    const json=await fetchTenrai('/schedules?time_zone=America%2FNew_York&limit=100&sfw-strict=true');
    const rows=(json.data||[]).filter(item=>item.airing&&item.broadcast?.day).sort((a,b)=>String(a.broadcast?.day||"").localeCompare(String(b.broadcast?.day||"")));
    if(!rows.length){host.innerHTML='<div class="empty-state">No upcoming broadcast entries were returned.</div>';return;}
    host.innerHTML=rows.map(item=>`<article class="calendar-item"><div class="calendar-time">${escapeHTML(item.broadcast?.day||"Schedule")}</div><div class="calendar-title-block">${item.images?.jpg?.image_url?`<img src="${escapeHTML(item.images.jpg.image_url)}" alt="">`:""}<strong>${escapeHTML(item.title||"Untitled")}</strong><small>${escapeHTML(item.broadcast?.time||"Time unavailable")} · ${escapeHTML(item.type||"Anime")} · ${escapeHTML(item.status||"")}</small></div><a class="secondary-button" href="${escapeHTML(item.url||"https://myanimelist.net/")}" target="_blank" rel="noopener">Details ↗</a></article>`).join("");
  }catch(error){host.innerHTML=tenraiAllowed()?'<div class="empty-state">Calendar data could not be loaded. Please refresh later.</div>':'<div class="empty-state">The calendar data connection is waiting for parent/guardian review of the catalog provider terms.</div>';}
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
async function findByScene(file) {
  const body=new FormData();body.append("image",file);
  const response=await fetch("https://api.trace.moe/search?anilistInfo",{method:"POST",body});
  if(!response.ok)throw new Error(`Screenshot matcher returned ${response.status}`);
  const json=await response.json();
  return (json.result||[]).map(result=>{const anime=result.anilist||{};const mapped={id:`trace-${anime.id}`,anilistId:anime.id,type:"ANIME",title:anime.title||{},format:anime.format,episodes:anime.episodes,seasonYear:anime.seasonYear,averageScore:anime.meanScore,coverImage:anime.coverImage,bannerImage:anime.bannerImage,siteUrl:`https://anilist.co/anime/${anime.id}`,genres:anime.genres||[],tags:(anime.tags||[]).map(tag=>typeof tag==="string"?{name:tag}:tag),description:"",_finderScore:Math.round((result.similarity||0)*100),_finderSource:"Screenshot match",_episode:result.episode,_time:result.from};traceFinderCache.set(mapped.id,mapped);return mapped;});
}
async function combinedFinder(){
  const file=$("#sceneFile").files[0],host=$("#finderResults"),status=$("#finderStatus"),button=$("#combinedFinderButton");
  if(!file){toast("Choose a screenshot first.");status.textContent="Choose a screenshot to begin.";return;}
  if(!file.type.startsWith("image/")){status.textContent="Please choose an image file.";return;}
  if(file.size>12*1024*1024){status.textContent="Please choose an image smaller than 12 MB.";return;}
  button.disabled=true;button.textContent="Searching screenshot…";status.textContent="Checking the screenshot against anime scenes…";host.innerHTML='<div class="loading" role="status">Finding possible matches…</div>';
  try{const results=await findByScene(file);host.innerHTML=results.length?results.slice(0,12).map(item=>`<div class="finder-result-wrap">${card(item)}<div class="finder-match-note">Screenshot match · ${item._finderScore}%${item._episode?` · Episode ${item._episode}`:""}</div></div>`).join(""):'<div class="empty-state">No close matches found. Try a clearer frame from the scene.</div>';bindCards(host);status.textContent="Screenshot search complete.";}
  catch(error){console.error(error);host.innerHTML='<div class="empty-state">Screenshot matching is temporarily unavailable. Please try again later.</div>';status.textContent="The screenshot service could not complete this search.";}
  finally{button.disabled=false;button.textContent="Find anime from screenshot";}
}
function isMobileNavigation(){return window.matchMedia("(max-width: 699px)").matches;}
function updateLayoutMode(){
  const mobile=isMobileNavigation();document.body.classList.toggle("mobile-navigation",mobile);
  if(mobile){$$(".page").forEach(section=>section.classList.toggle("active",section.id===`page-${state.page}`));}
}

function openPage(page) {
  state.page=page;
  const mobile=isMobileNavigation();
  if(mobile){$$ (".page").forEach(section=>section.classList.toggle("active",section.id===`page-${page}`));}
  else{const target=$("#page-"+page);if(target)target.scrollIntoView({behavior:"smooth",block:"start"});}
  $$(".menu-link").forEach(button=>button.classList.toggle("active",button.dataset.page===page));
  closeMenu();
  if(page==="discover")loadRankings();
  if(page==="mylist")renderMyList();
  if(page==="account")refreshAuth();
  if(page==="calendar"){state.media="ANIME";$("#mediaSelect").value="ANIME";loadCalendar();}
  if(page==="news")loadNews();
  if(page==="recommendations"){renderFilters();makeRecommendations();}
}
function closeMenu(){$("#sideMenu").classList.remove("open");$("#menuScrim").classList.remove("show");$("#menuButton").setAttribute("aria-expanded","false");$("#sideMenu").setAttribute("aria-hidden","true");}
function openMenu(){$("#sideMenu").classList.add("open");$("#menuScrim").classList.add("show");$("#menuButton").setAttribute("aria-expanded","true");$("#sideMenu").setAttribute("aria-hidden","false");}
function setMedia(value){if(state.page==="calendar")value="ANIME";state.media=value;$("#mediaSelect").value=value;loadRankings();if(!isMobileNavigation()){renderFilters();makeRecommendations();}else if(state.page==="recommendations"){renderFilters();makeRecommendations();}if(state.page==="mylist")searchMyList();}
function setTheme(mode){const dark=mode==="dark";document.body.classList.toggle("theme-dark",dark);localStorage.setItem("anisaga-theme",dark?"dark":"light");const button=$("#themeToggle");if(button){button.textContent=dark?"☀":"☾";button.setAttribute("aria-pressed",String(dark));button.setAttribute("aria-label",dark?"Switch to light mode":"Switch to dark mode");button.title=dark?"Switch to light mode":"Switch to dark mode";}const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=dark?"#0D0F18":"#FFFDF9";}
function init(){
  setTheme(localStorage.getItem("anisaga-theme")||"light");
  $("#themeToggle").onclick=()=>setTheme(document.body.classList.contains("theme-dark")?"light":"dark");
  updateLayoutMode();window.addEventListener("resize",updateLayoutMode);
  $("#menuButton").onclick=openMenu;$("#closeMenu").onclick=closeMenu;$("#menuScrim").onclick=closeMenu;
  $$(".menu-link").forEach(button=>button.onclick=()=>openPage(button.dataset.page));
  $("#mediaSelect").value=state.media;$("#mediaSelect").onchange=event=>setMedia(event.target.value);
  $("#applyRecommendations").onclick=makeRecommendations;
  $$(".view-mode").forEach(button=>button.onclick=()=>{$$(".view-mode").forEach(x=>{x.classList.toggle("active",x===button);x.setAttribute("aria-pressed",String(x===button));});$("#recommendationResults").classList.toggle("list-view",button.dataset.view==="list");});
  let recommendationSearchTimer;$("#recommendationSearch").addEventListener("input",()=>{clearTimeout(recommendationSearchTimer);recommendationSearchTimer=setTimeout(makeRecommendations,280);});
  $("#resetFilters").onclick=()=>{state.filters={};state.filterPrefs={};save("af-filters",state.filters);save("af-filter-prefs",state.filterPrefs);renderFilters();};
  $("#refreshCalendar").onclick=loadCalendar;$("#refreshNews").onclick=loadNews;
  $("#advancedToggle").onclick=()=>$("#filtersDialog").showModal();$("#closeFilters").onclick=()=>$("#filtersDialog").close();
  $$(".recommend-category").forEach(button=>button.onclick=()=>{$$(".recommend-category").forEach(x=>x.classList.toggle("active",x===button));$("#recommendationHeading").textContent=({personal:"Picked for you",similar:"Similar to your favorites",gems:"Hidden gems",community:"Research-supported discoveries"})[button.dataset.recCategory];makeRecommendations();});
  $("#combinedFinderButton").onclick=combinedFinder;
  $("#sceneFile").onchange=event=>{const file=event.target.files[0];if(!file){$("#scenePreviewWrap").classList.add("hidden");return;}const preview=$("#scenePreview");if(preview.dataset.objectUrl)URL.revokeObjectURL(preview.dataset.objectUrl);preview.dataset.objectUrl=URL.createObjectURL(file);preview.src=preview.dataset.objectUrl;$("#scenePreviewWrap").classList.remove("hidden");$("#finderStatus").textContent=`Selected ${file.name}. Ready to search.`;};
  $("#myListSearchButton").onclick=searchMyList;$("#myListSearch").addEventListener("keydown",event=>{if(event.key==="Enter")searchMyList();});liveSearch($("#myListSearch"),searchMyList);
  $$(".list-tab").forEach(button=>button.onclick=()=>{$$(".list-tab").forEach(tab=>tab.classList.toggle("active",tab===button));state.listFilter=button.dataset.list;renderMyList();});
  $("#exportList").onclick=()=>{const blob=new Blob([JSON.stringify({version:1,exportedAt:new Date().toISOString(),items:state.list},null,2)],{type:"application/json"});const link=document.createElement("a");link.href=URL.createObjectURL(blob);link.download="anime-finder-list.json";link.click();URL.revokeObjectURL(link.href);};
  $("#importList").onchange=async event=>{try{const file=event.target.files[0];if(!file)return;const data=JSON.parse(await file.text());const items=Array.isArray(data)?data:data.items;if(!Array.isArray(items))throw new Error("Invalid list");const merged=[...state.list];items.forEach(item=>{if(!merged.some(existing=>String(existing.id)===String(item.id)))merged.push(item);});state.list=merged;save("af-list",merged);renderMyList();toast("List imported");}catch{toast("That JSON file could not be imported");}event.target.value="";};
  $("#signInButton").onclick=signInOrCreate;$("#closeAuthDialog").onclick=()=>$("#authDialog").close();$("#authForm").addEventListener("submit",submitAuth);$("#authModeButton").onclick=()=>setAuthMode(authMode==="signin"?"signup":"signin");$("#resetPasswordButton").onclick=sendPasswordReset;
  $("#signOutButton").onclick=async()=>{if(!supabaseClient)return;const {error}=await supabaseClient.auth.signOut();if(error){toast("Could not sign out");return;}await refreshAuth();toast("Signed out");};$("#syncAccountButton").onclick=syncAccount;$("#saveProfileButton").onclick=saveProfile;
  renderFilters();renderMyList();state.media="ANIME";$("#mediaSelect").value="ANIME";
  // Discover is requested immediately on first load; collections are fetched in parallel and do not depend on changing media type.
  loadRankings();
  if(!isMobileNavigation()){
    const sectionObserver=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.isIntersecting){const page=entry.target.id.replace("page-","");if(entry.intersectionRatio>=0.18){state.page=page;$$ (".menu-link").forEach(button=>button.classList.toggle("active",button.dataset.page===page));}if(page==="calendar"&&!entry.target.dataset.loaded){entry.target.dataset.loaded="1";loadCalendar();}if(page==="news"&&!entry.target.dataset.loaded){entry.target.dataset.loaded="1";loadNews();}if(page==="recommendations"&&!entry.target.dataset.loaded){entry.target.dataset.loaded="1";makeRecommendations();}}}},{rootMargin:"0px 0px -35% 0px",threshold:[0.18,0.4,0.65]});
    $$(".page").forEach(section=>sectionObserver.observe(section));
  }
  $("#importUsernameButton").onclick=importByUsername;
  if(supabaseClient)supabaseClient.auth.onAuthStateChange(async(_event,session)=>{await refreshAuth();if(session?.user)await loadAccountData();});
  refreshAuth();
}

document.addEventListener("DOMContentLoaded",init);
