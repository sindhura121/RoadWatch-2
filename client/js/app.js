// client/js/app.js  –  RoadWatch v2
// NEW FEATURES:
//  1. Resolved → disappear from map (admin marks resolved)
//  2. Route finder uses ADDRESS search (Nominatim geocoding)
//  3. Safe Zone / Danger Zone circles on map
//  4. Live navigation: blue dot, turn-by-turn directions
//  5. Proximity alerts while navigating (hazards, poles ahead)

// ─── State ────────────────────────────────────────────────────────────────────
let map, currentUser=null, segments=[], reports=[];
let segmentLayers={}, reportMarkers=[], routeLines=[], zoneCircles=[];
let pendingLatLng=null, lastRoutes=[];
// Navigation
let navActive=false, navWatchId=null, navMarker=null, navRoute=null;
let navStepIndex=0, navAlertCooldown={}, navAccuracyCircle=null;
let browseAlertShown=false;

// ─── Bootstrap ────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded',()=>{
  const token=localStorage.getItem('rw_token');
  const user=localStorage.getItem('rw_user');
  if(token&&user){currentUser=JSON.parse(user);showApp();}
  else showAuth();
});

function showAuth(){
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('app-screen').classList.add('hidden');
}
function showApp(){
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.remove('hidden');
  document.getElementById('user-name').textContent=currentUser.name;
  document.getElementById('user-role').textContent=currentUser.role.toUpperCase();
  document.getElementById('trust-score').textContent=`Trust: ${currentUser.trust_score}`;
  if(currentUser.role==='admin') document.getElementById('admin-btn').classList.remove('hidden');
  initMap(); loadData();
}

document.getElementById('show-register').addEventListener('click',()=>{
  document.getElementById('login-form').classList.add('hidden');
  document.getElementById('register-form').classList.remove('hidden');
});
document.getElementById('show-login').addEventListener('click',()=>{
  document.getElementById('register-form').classList.add('hidden');
  document.getElementById('login-form').classList.remove('hidden');
});
document.getElementById('login-btn').addEventListener('click',async()=>{
  try{
    const data=await API.login(document.getElementById('login-email').value.trim(),document.getElementById('login-password').value);
    localStorage.setItem('rw_token',data.token);
    localStorage.setItem('rw_user',JSON.stringify(data.user));
    currentUser=data.user; showApp();
  }catch(err){showToast(err.message,'error');}
});
document.getElementById('register-btn').addEventListener('click',async()=>{
  try{
    const data=await API.register(
      document.getElementById('reg-name').value.trim(),
      document.getElementById('reg-email').value.trim(),
      document.getElementById('reg-password').value,
      document.getElementById('reg-role').value
    );
    localStorage.setItem('rw_token',data.token);
    localStorage.setItem('rw_user',JSON.stringify(data.user));
    currentUser=data.user; showApp();
  }catch(err){showToast(err.message,'error');}
});
document.getElementById('logout-btn').addEventListener('click',()=>{
  stopNavigation();
  localStorage.removeItem('rw_token'); localStorage.removeItem('rw_user');
  currentUser=null; showAuth();
});

// ─── Map Init ─────────────────────────────────────────────────────────────────
function initMap(){
  if(map)return;
  map=L.map('map',{zoomControl:false}).setView([28.6200,77.2150],14);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',{
    attribution:'© OpenStreetMap © CARTO',subdomains:'abcd',maxZoom:20,
  }).addTo(map);
  L.control.zoom({position:'bottomright'}).addTo(map);
  map.on('click',(e)=>{
    if(currentUser?.role!=='driver')return;
    pendingLatLng=e.latlng;
    openReportModal(e.latlng.lat,e.latlng.lng);
  });
  map.on('moveend',checkBrowseAlerts);
}

// ─── Data ─────────────────────────────────────────────────────────────────────
async function loadData(){
  try{
    const[segData,repData]=await Promise.all([API.getSegments(),API.getReports()]);
    segments=segData.segments; reports=repData.reports;
    renderSegments(); renderReportMarkers(); renderZones();
    if(currentUser?.role==='admin') renderAdminPanel();
  }catch(err){showToast('Failed to load: '+err.message,'error');}
}

// ─── Colour helper ────────────────────────────────────────────────────────────
function scoreToColor(score){
  if(score<=30)return'#22c55e';
  if(score<=60)return'#eab308';
  return'#ef4444';
}

// ─── FEATURE 1: Segments – hide resolved ─────────────────────────────────────
function renderSegments(){
  Object.values(segmentLayers).forEach(l=>map.removeLayer(l));
  segmentLayers={};
  segments.forEach(seg=>{
    if(!seg.bbox||seg.status==='resolved')return; // RESOLVED = HIDDEN
    const{minLat,minLng,maxLat,maxLng}=seg.bbox;
    const color=scoreToColor(seg.danger_score);
    const rect=L.rectangle([[minLat,minLng],[maxLat,maxLng]],{
      color,weight:1.5,fillColor:color,fillOpacity:0.18,opacity:0.7,
    });
    const badge={open:'🟢 Open',under_repair:'🔧 Under Repair'}[seg.status]||seg.status;
    rect.bindPopup(`
      <div class="seg-popup">
        <h3>${seg.name}</h3>
        <div class="score-badge" style="background:${color}22;border:1px solid ${color}">
          <span class="score-val" style="color:${color}">${seg.danger_score}</span>
          <span class="score-label">/ 100 Danger Score</span>
        </div>
        <p>Reports (7d):<b>${seg.reports_count_7d}</b> | Total:<b>${seg.total_reports}</b></p>
        <p>Status:<b>${badge}</b></p>
        ${currentUser?.role==='admin'?adminSegCtrl(seg):''}
      </div>`);
    rect.on('popupopen',()=>{
      ['open','under_repair','resolved'].forEach(s=>{
        const btn=document.getElementById(`seg-status-${s}-${seg._id}`);
        if(btn)btn.addEventListener('click',()=>changeSegmentStatus(seg._id,s));
      });
    });
    rect.addTo(map);
    segmentLayers[seg._id]=rect;
  });
}

function adminSegCtrl(seg){
  return`<div class="admin-seg-btns">
    <button id="seg-status-open-${seg._id}" class="seg-btn btn-green">Open</button>
    <button id="seg-status-under_repair-${seg._id}" class="seg-btn btn-yellow">Under Repair</button>
    <button id="seg-status-resolved-${seg._id}" class="seg-btn btn-blue">✅ Mark Resolved</button>
  </div>
  <p style="font-size:10px;color:#94a3b8;margin-top:4px">Resolved = removed from map immediately.</p>`;
}

async function changeSegmentStatus(segId,status){
  try{
    await API.updateSegmentStatus(segId,status);
    showToast(status==='resolved'?'✅ Resolved! Removed from map.':` Marked ${status}`,'success');
    await loadData(); map.closePopup();
  }catch(err){showToast(err.message,'error');}
}

// ─── FEATURE 3: Zone circles ──────────────────────────────────────────────────
function renderZones(){
  zoneCircles.forEach(c=>map.removeLayer(c));
  zoneCircles=[];
  segments.forEach(seg=>{
    if(!seg.center_lat||seg.status==='resolved')return;
    const safe=seg.danger_score<=30, danger=seg.danger_score>60;
    if(!safe&&!danger)return;
    const color=safe?'#22c55e':'#ef4444';
    const label=safe?'✅ SAFE ZONE':'⚠ DANGER ZONE';
    const c=L.circle([seg.center_lat,seg.center_lng],{
      radius:420,color,weight:2,fillColor:color,
      fillOpacity:danger?0.10:0.06,
      dashArray:safe?'4 6':null,
    });
    c.bindTooltip(label,{permanent:false,direction:'top',className:safe?'zone-tip-safe':'zone-tip-danger'});
    c.addTo(map);
    zoneCircles.push(c);
  });
}

// ─── Report markers – hide on resolved segments ───────────────────────────────
const TYPE_ICONS={
  pothole:'🕳️',
  crack:'⚡',
  uneven:'〰️',
  flooding:'💧',
  pole:'🚧',       // fallen electric pole / street pole
  debris:'🪨',     // rocks, rubble, garbage on road
  tree:'🌳',       // fallen tree or branch blocking road
  accident:'🚗',   // vehicle accident or breakdown
  construction:'🏗️', // construction blocking road
  animal:'🐄',     // animal on road
};
const SEV_COLORS={low:'#22c55e',medium:'#eab308',high:'#ef4444'};

function renderReportMarkers(){
  reportMarkers.forEach(m=>map.removeLayer(m));
  reportMarkers=[];
  reports.forEach(r=>{
    // dismissed = fake/spam → hide
    // resolved  = obstacle fixed/removed → hide (it's gone from road)
    if(r.status==='dismissed'||r.status==='resolved')return;
    // if segment is resolved → problem fixed → hide all its reports
    const segId=r.segment_id?._id||r.segment_id;
    const seg=segments.find(s=>String(s._id)===String(segId));
    if(seg?.status==='resolved')return;
    // confirmed = real hazard → SHOW on map (stays visible, helps other drivers)
    // open = pending review → also show on map
    // Confirmed reports get a checkmark ring, open reports get normal pin
    const isConfirmed = r.status === 'confirmed';
    const pinBorder = isConfirmed ? 'border:2px solid #fff;box-shadow:0 0 0 3px #22c55e,0 2px 8px #0006' : 'box-shadow:0 2px 8px #0006';
    const icon=L.divIcon({
      className:'',
      html:`<div class="report-pin" style="background:${SEV_COLORS[r.severity]};${pinBorder}">${TYPE_ICONS[r.type]||'📍'}</div>`,
      iconSize:[32,32],iconAnchor:[16,32],
    });
    const m=L.marker([r.lat,r.lng],{icon});
    const statusLabel = r.status==='confirmed'
      ? '<span style="color:#22c55e;font-weight:700">✅ Confirmed – Real hazard</span>'
      : '<span style="color:#eab308;font-weight:700">🕐 Open – Pending review</span>';
    m.bindPopup(`
      <div class="rep-popup">
        <div class="rep-header">
          <span class="rep-type">${TYPE_ICONS[r.type]} ${r.type[0].toUpperCase()+r.type.slice(1)}</span>
          <span class="rep-sev" style="background:${SEV_COLORS[r.severity]}">${r.severity}</span>
        </div>
        ${r.photo_url?`<img src="http://localhost:5001${r.photo_url}" class="rep-photo"/>`:''}
        <p>${r.description||'No description'}</p>
        <p>📅 ${new Date(r.timestamp).toLocaleDateString()} | 👤 ${r.user_id?.name||'Unknown'}</p>
        <p>Status: ${statusLabel}</p>
        ${currentUser?.role==='admin'&&r.status==='open'?`
          <div class="admin-rep-btns">
            <button onclick="confirmReport('${r._id}')" class="btn-green">✅ Confirm</button>
            <button onclick="dismissReport('${r._id}')" class="btn-red">❌ Dismiss</button>
          </div>`:''}
        ${currentUser?.role==='admin'&&r.status==='confirmed'?`
          <div class="admin-rep-btns" style="margin-top:8px">
            <button onclick="resolveReport('${r._id}')" class="btn-blue" style="width:100%">
              🔧 Mark as Fixed / Removed from Road
            </button>
          </div>
          <p style="font-size:10px;color:#94a3b8;margin-top:4px">
            Use this when the pole/debris/obstacle has been physically removed.
          </p>`:''}
      </div>`);
    m.addTo(map); reportMarkers.push(m);
  });
}

window.confirmReport=async(id)=>{try{await API.updateReport(id,'confirmed');showToast('Confirmed','success');map.closePopup();await loadData();}catch(e){showToast(e.message,'error');}};
window.dismissReport=async(id)=>{try{await API.updateReport(id,'dismissed');showToast('Dismissed & removed from map','success');map.closePopup();await loadData();}catch(e){showToast(e.message,'error');}};

// ─── Browse alerts ────────────────────────────────────────────────────────────
function checkBrowseAlerts(){
  if(!map||!segments.length||navActive)return;
  if(map.getZoom()<13){browseAlertShown=false;return;}
  const center=map.getCenter();
  const near=segments.filter(s=>s.danger_score>60&&s.center_lat&&s.status!=='resolved'&&
    map.distance(center,L.latLng(s.center_lat,s.center_lng))<800);
  if(near.length&&!browseAlertShown){
    browseAlertShown=true;
    const top=near.sort((a,b)=>b.danger_score-a.danger_score)[0];
    showAlertBanner(`⚠️ High-risk road nearby – ${top.name} (${top.danger_score}%) — Slow down!`);
  }else if(!near.length){browseAlertShown=false;hideAlertBanner();}
}
function showAlertBanner(msg){const b=document.getElementById('alert-banner');b.textContent=msg;b.classList.add('visible');}
function hideAlertBanner(){document.getElementById('alert-banner').classList.remove('visible');}

// ─── Report modal ─────────────────────────────────────────────────────────────
function openReportModal(lat,lng){
  document.getElementById('report-lat').value=lat.toFixed(6);
  document.getElementById('report-lng').value=lng.toFixed(6);
  document.getElementById('report-modal').classList.add('visible');
}
document.getElementById('close-report-modal').addEventListener('click',()=>document.getElementById('report-modal').classList.remove('visible'));
document.getElementById('use-gps-btn').addEventListener('click',()=>{
  navigator.geolocation.getCurrentPosition(
    pos=>{document.getElementById('report-lat').value=pos.coords.latitude.toFixed(6);document.getElementById('report-lng').value=pos.coords.longitude.toFixed(6);showToast('GPS captured','success');},
    ()=>showToast('GPS unavailable','error')
  );
});
document.getElementById('submit-report-btn').addEventListener('click',async()=>{
  const lat=document.getElementById('report-lat').value;
  const lng=document.getElementById('report-lng').value;
  if(!lat||!lng)return showToast('Click map or use GPS','error');
  const fd=new FormData();
  fd.append('lat',lat);fd.append('lng',lng);
  fd.append('type',document.getElementById('report-type').value);
  fd.append('severity',document.getElementById('report-severity').value);
  fd.append('description',document.getElementById('report-desc').value);
  const ph=document.getElementById('report-photo').files[0];
  if(ph)fd.append('photo',ph);
  try{
    document.getElementById('submit-report-btn').textContent='Submitting…';
    await API.createReport(fd);
    showToast('Report submitted!','success');
    document.getElementById('report-modal').classList.remove('visible');
    document.getElementById('submit-report-btn').textContent='Submit Report';
    await loadData();
  }catch(err){showToast(err.message,'error');document.getElementById('submit-report-btn').textContent='Submit Report';}
});
document.getElementById('report-btn').addEventListener('click',()=>{
  if(currentUser?.role!=='driver')return showToast('Only drivers can report','error');
  openReportModal(map.getCenter().lat,map.getCenter().lng);
});

// ─── FEATURE 2: Route finder with ADDRESS search ──────────────────────────────
document.getElementById('route-btn').addEventListener('click',()=>document.getElementById('route-panel').classList.toggle('visible'));
document.getElementById('close-route-panel').addEventListener('click',()=>document.getElementById('route-panel').classList.remove('visible'));

async function geocodeAddress(addr){
  const url=`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(addr)}&limit=1`;
  const res=await fetch(url,{headers:{'Accept-Language':'en'}});
  const data=await res.json();
  if(!data.length)throw new Error(`Address not found: "${addr}"`);
  return{lat:parseFloat(data[0].lat),lng:parseFloat(data[0].lon),name:data[0].display_name.split(',')[0]};
}

document.getElementById('find-route-btn').addEventListener('click',async()=>{
  const fromAddr=document.getElementById('from-address').value.trim();
  const toAddr=document.getElementById('to-address').value.trim();
  if(!fromAddr||!toAddr)return showToast('Enter both From and To addresses','error');
  const btn=document.getElementById('find-route-btn');
  btn.textContent='Searching…';
  try{
    const[from,to]=await Promise.all([geocodeAddress(fromAddr),geocodeAddress(toAddr)]);
    showToast(`📍 ${from.name} → ${to.name}`,'success');
    const{routes}=await API.getRoute(from.lat,from.lng,to.lat,to.lng);
    displayRoutes(routes,from,to);
  }catch(err){showToast(err.message,'error');}
  finally{btn.textContent='🔍 Find Safest Route';}
});

const ROUTE_COLORS=['#818cf8','#fb923c','#34d399'];

function displayRoutes(routes,from,to){
  routeLines.forEach(l=>map.removeLayer(l));
  routeLines=[];
  lastRoutes=routes;
  const container=document.getElementById('route-results');
  container.innerHTML='';

  routes.forEach((route,i)=>{
    const color=ROUTE_COLORS[i%3];
    const lls=route.waypoints.map(w=>[w.lat,w.lng]);
    const line=L.polyline(lls,{color,weight:5,opacity:0.85,dashArray:route.recommended?null:'8 5'});
    line.addTo(map); routeLines.push(line);

    // Highlight route segments by their danger color
    route.segments_on_route.forEach(seg=>{
      const sd=segments.find(s=>String(s._id)===String(seg.id));
      if(!sd?.bbox)return;
      const{minLat,minLng,maxLat,maxLng}=sd.bbox;
      const sc=scoreToColor(sd.danger_score);
      const box=L.rectangle([[minLat,minLng],[maxLat,maxLng]],{color:sc,weight:3,fillColor:sc,fillOpacity:0.28});
      box.addTo(map); routeLines.push(box);
    });

    const card=document.createElement('div');
    card.className=`route-card${route.recommended?' recommended':''}`;
    card.innerHTML=`
      <div class="route-header" style="border-left:3px solid ${color}">
        <span class="route-label">${route.label}</span>
        ${route.recommended?'<span class="rec-badge">✅ Recommended</span>':''}
      </div>
      <div class="route-stats">
        <span>Avg Danger:<b style="color:${scoreToColor(route.avg_danger)}">${route.avg_danger}</b></span>
        <span>Segments:<b>${route.segments_on_route.length}</b></span>
      </div>
      <div class="route-zone-tags">
        ${route.avg_danger<=30?'<span class="zone-tag safe">🟢 SAFE ROUTE</span>':route.avg_danger<=60?'<span class="zone-tag caution">🟡 USE CAUTION</span>':'<span class="zone-tag danger">🔴 DANGEROUS</span>'}
      </div>
      ${route.recommended?`<button class="start-nav-btn" onclick="startNavigation(${i})">🧭 Start Navigation</button>`:''}
    `;
    container.appendChild(card);
  });
  map.fitBounds([[from.lat,from.lng],[to.lat,to.lng]],{padding:[60,60]});
}

// ─── FEATURE 4 & 5: Live Navigation ──────────────────────────────────────────
window.startNavigation=function(routeIdx){
  if(!navigator.geolocation)return showToast('GPS not supported','error');
  const route=lastRoutes[routeIdx];
  if(!route)return;
  navRoute=route; navStepIndex=0; navActive=true; navAlertCooldown={};

  document.getElementById('route-panel').classList.remove('visible');
  document.getElementById('nav-panel').classList.add('visible');
  document.getElementById('nav-route-name').textContent=route.label;

  const blueIcon=L.divIcon({className:'',html:'<div class="nav-dot"></div>',iconSize:[20,20],iconAnchor:[10,10]});
  navMarker=L.marker([route.waypoints[0].lat,route.waypoints[0].lng],{icon:blueIcon,zIndexOffset:1000}).addTo(map);

  renderNavStep();

  navWatchId=navigator.geolocation.watchPosition(onNavPosition,
    ()=>showToast('GPS signal lost','error'),
    {enableHighAccuracy:true,maximumAge:2000,timeout:10000}
  );
  showToast('🧭 Navigation started!','success');
};

function onNavPosition(pos){
  const lat=pos.coords.latitude, lng=pos.coords.longitude, acc=pos.coords.accuracy;
  if(navMarker)navMarker.setLatLng([lat,lng]);
  if(navAccuracyCircle)map.removeLayer(navAccuracyCircle);
  navAccuracyCircle=L.circle([lat,lng],{radius:acc,color:'#6366f1',fillColor:'#6366f1',fillOpacity:0.08,weight:1}).addTo(map);
  map.setView([lat,lng],16);

  // Advance step if close enough to next waypoint
  if(navRoute&&navStepIndex<navRoute.waypoints.length-1){
    const next=navRoute.waypoints[navStepIndex+1];
    if(map.distance([lat,lng],[next.lat,next.lng])<80){navStepIndex++;renderNavStep();}
  }
  checkNavAlerts(lat,lng);
}

function checkNavAlerts(lat,lng){
  const now=Date.now();
  // Dangerous segments within 300m
  segments.forEach(seg=>{
    if(seg.danger_score<=40||seg.status==='resolved'||!seg.center_lat)return;
    const dist=map.distance([lat,lng],[seg.center_lat,seg.center_lng]);
    const last=navAlertCooldown[seg._id]||0;
    if(dist<300&&now-last>60000){
      navAlertCooldown[seg._id]=now;
      const lbl=seg.danger_score>60?'🔴 DANGER':'🟡 CAUTION';
      triggerNavAlert(`${lbl} ahead! ${seg.name} — Score ${seg.danger_score}. Slow down!`);
    }
  });
  // Individual hazard reports within 150m (poles, potholes etc.)
  reports.forEach(r=>{
    if(r.status==='dismissed')return;
    const dist=map.distance([lat,lng],[r.lat,r.lng]);
    const key=`r_${r._id}`, last=navAlertCooldown[key]||0;
    if(dist<150&&now-last>45000){
      navAlertCooldown[key]=now;
      triggerNavAlert(`${TYPE_ICONS[r.type]||'⚠️'} ${r.type.toUpperCase()} ${Math.round(dist)}m ahead! (${r.severity} severity)`);
    }
  });
}

function triggerNavAlert(msg){
  showAlertBanner(msg);
  const el=document.getElementById('nav-alert-text');
  if(el){el.textContent=msg;el.parentElement.classList.add('visible');}
  if(navigator.vibrate)navigator.vibrate([300,100,300]);
  setTimeout(()=>{hideAlertBanner();const e=document.getElementById('nav-alert-text');if(e)e.parentElement.classList.remove('visible');},6000);
}

function renderNavStep(){
  if(!navRoute)return;
  const wp=navRoute.waypoints, idx=navStepIndex;
  const dirs=[];
  for(let i=0;i<wp.length-1;i++){
    dirs.push({ins:bearingToInstruction(getBearing(wp[i],wp[i+1]),i),dist:Math.round(haversineMetres(wp[i],wp[i+1]))});
  }
  dirs.push({ins:'🏁 You have arrived!',dist:0});
  const step=dirs[Math.min(idx,dirs.length-1)];
  document.getElementById('nav-instruction').textContent=step.ins;
  document.getElementById('nav-distance').textContent=step.dist>0?`In ${step.dist}m`:'';
  document.getElementById('nav-progress').textContent=`Step ${Math.min(idx+1,wp.length)} of ${wp.length}`;

  // Current road safety status
  const cw=wp[idx];
  const cs=segments.find(s=>{
    if(!s.bbox)return false;
    const{minLat,minLng,maxLat,maxLng}=s.bbox;
    return cw.lat>=minLat&&cw.lat<=maxLat&&cw.lng>=minLng&&cw.lng<=maxLng;
  });
  const se=document.getElementById('nav-road-safety');
  if(se){
    if(cs){
      const col=scoreToColor(cs.danger_score);
      const lbl=cs.danger_score<=30?'🟢 SAFE ROAD':cs.danger_score<=60?'🟡 CAUTION':'🔴 DANGER';
      se.innerHTML=`<span style="color:${col}">${lbl} — Score: ${cs.danger_score}</span>`;
    }else{
      se.innerHTML='<span style="color:#22c55e">🟢 No hazards reported</span>';
    }
  }
  if(idx>=wp.length-1){showToast('🏁 Arrived at destination!','success');stopNavigation();}
}

function stopNavigation(){
  if(navWatchId!==null)navigator.geolocation.clearWatch(navWatchId);
  navWatchId=null;navActive=false;navRoute=null;navStepIndex=0;navAlertCooldown={};
  if(navMarker){map.removeLayer(navMarker);navMarker=null;}
  if(navAccuracyCircle){map.removeLayer(navAccuracyCircle);navAccuracyCircle=null;}
  document.getElementById('nav-panel').classList.remove('visible');
  hideAlertBanner();
}
document.getElementById('stop-nav-btn').addEventListener('click',()=>{stopNavigation();showToast('Navigation stopped','info');});

// ─── Geometry helpers ─────────────────────────────────────────────────────────
function getBearing(a,b){
  const dl=(b.lng-a.lng)*Math.PI/180,la=a.lat*Math.PI/180,lb=b.lat*Math.PI/180;
  return(Math.atan2(Math.sin(dl)*Math.cos(lb),Math.cos(la)*Math.sin(lb)-Math.sin(la)*Math.cos(lb)*Math.cos(dl))*180/Math.PI+360)%360;
}
function bearingToInstruction(b,i){
  if(i===0)return'🚦 Start — Head '+['North','NE','East','SE','South','SW','West','NW'][Math.round(b/45)%8];
  if(b<30||b>330)return'⬆️ Continue straight';
  if(b<90)return'↗️ Turn slight right';
  if(b<150)return'➡️ Turn right';
  if(b<210)return'↩️ U-turn';
  if(b<270)return'⬅️ Turn left';
  return'↖️ Turn slight left';
}
function haversineMetres(a,b){
  const R=6371000,dl=(b.lat-a.lat)*Math.PI/180,dg=(b.lng-a.lng)*Math.PI/180;
  const x=Math.sin(dl/2)**2+Math.cos(a.lat*Math.PI/180)*Math.cos(b.lat*Math.PI/180)*Math.sin(dg/2)**2;
  return R*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}

// ─── Admin panel ──────────────────────────────────────────────────────────────
document.getElementById('admin-btn')?.addEventListener('click',()=>{document.getElementById('admin-panel').classList.toggle('visible');renderAdminPanel();});
document.getElementById('close-admin-panel').addEventListener('click',()=>document.getElementById('admin-panel').classList.remove('visible'));

function renderAdminPanel(){
  const list=document.getElementById('admin-report-list');
  list.innerHTML='';
  // Admin sees both open AND confirmed reports
  // Open = needs review | Confirmed = needs fixing
  const adminReports = reports.filter(r=>r.status==='open'||r.status==='confirmed');
  if(!adminReports.length){list.innerHTML='<p class="no-reports">No active reports 🎉</p>';return;}

  // Show open ones first (need action), then confirmed (need fixing)
  const sorted = [...adminReports].sort((a,b)=>{
    if(a.status==='open'&&b.status!=='open')return -1;
    if(b.status==='open'&&a.status!=='open')return 1;
    // Urgent types first
    const urgent=['pole','tree','debris','accident'];
    if(urgent.includes(a.type)&&!urgent.includes(b.type))return -1;
    if(urgent.includes(b.type)&&!urgent.includes(a.type))return 1;
    return 0;
  });

  sorted.forEach(r=>{
    const div=document.createElement('div');
    div.className='admin-report-item';
    // Check if this is an urgent obstacle type
    const isUrgent = ['pole','tree','debris','accident','construction','animal'].includes(r.type);
    const urgentBadge = isUrgent
      ? `<span class="urgent-badge">🚨 URGENT</span>`
      : '';

    div.innerHTML=`
      <div class="ari-header">
        <span class="ari-type">${TYPE_ICONS[r.type]||'📍'} ${r.type}</span>
        <span class="ari-sev" style="background:${SEV_COLORS[r.severity]}">${r.severity}</span>
        ${urgentBadge}
      </div>
      ${r.photo_url?`<img src="http://localhost:5001${r.photo_url}" class="ari-photo"/>`:''}
      <p class="ari-desc">${r.description||'No description'}</p>
      <p class="ari-meta">📅 ${new Date(r.timestamp).toLocaleDateString()} | 👤 ${r.user_id?.name||'Unknown'}</p>

      ${r.status==='open'?`
      <div class="ari-btns">
        <button class="btn-green" onclick="confirmReport('${r._id}')">✅ Confirm</button>
        <button class="btn-red" onclick="dismissReport('${r._id}')">❌ Dismiss</button>
      </div>`:''}

      ${r.status==='confirmed'?`
      <div class="ari-status-confirmed">✅ Confirmed hazard — visible to all drivers</div>
      <button class="btn-resolve" onclick="resolveReport('${r._id}')">
        🔧 Mark as Fixed / Removed from Road
      </button>`:''}
    `;
    div.addEventListener('click',e=>{if(e.target.tagName==='BUTTON')return;map.setView([r.lat,r.lng],16);});
    list.appendChild(div);
  });
}

// ─── Toast ────────────────────────────────────────────────────────────────────
function showToast(msg,type='info'){
  const t=document.getElementById('toast');
  t.textContent=msg; t.className=`toast toast-${type} visible`;
  setTimeout(()=>t.classList.remove('visible'),4000);
}
