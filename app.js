(() => {
'use strict';
const API = 'https://fouryoo.onrender.com/api';
const WS_API = API.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
let realtimeOrderSockets = new Map();
let realtimeOrderRetryTimers = new Map();
let realtimeOrderIds = new Set();
let realtimeOrderToken = '';
let realtimeOrderCallback = null;
let realtimeRefreshTimer = null;
function stopRealtimeOrders(){
 realtimeOrderIds.clear();
 realtimeOrderRetryTimers.forEach(timer=>clearTimeout(timer));
 realtimeOrderRetryTimers.clear();
 realtimeOrderSockets.forEach(socket=>{try{socket.close()}catch{}});
 realtimeOrderSockets.clear();
 realtimeOrderToken='';
 realtimeOrderCallback=null;
 if(realtimeRefreshTimer){clearTimeout(realtimeRefreshTimer);realtimeRefreshTimer=null;}
}
function scheduleRealtimeRefresh(){
 if(realtimeRefreshTimer)clearTimeout(realtimeRefreshTimer);
 realtimeRefreshTimer=setTimeout(()=>{realtimeRefreshTimer=null;realtimeOrderCallback?.();},250);
}
function connectRealtimeOrder(id){
 if(!state.token||!realtimeOrderIds.has(id)||realtimeOrderSockets.has(id))return;
 let socket;
 let connectedBefore=false;
 try{
  socket=new WebSocket(`${WS_API}/ws/orders/${id}`,['4yoo.realtime.v1',`bearer.${realtimeOrderToken}`]);
 }catch(e){return}
 realtimeOrderSockets.set(id,socket);
 socket.onopen=()=>{
  if(connectedBefore)scheduleRealtimeRefresh();
  connectedBefore=true;
 };
 socket.onmessage=event=>{
  try{
   const data=JSON.parse(event.data);
   if(data?.event==='order_state_updated')scheduleRealtimeRefresh();
  }catch{}
 };
 socket.onclose=()=>{
  if(realtimeOrderSockets.get(id)===socket)realtimeOrderSockets.delete(id);
  if(!state.token||!realtimeOrderIds.has(id))return;
  const old=realtimeOrderRetryTimers.get(id);
  if(old)clearTimeout(old);
  const timer=setTimeout(()=>{
   realtimeOrderRetryTimers.delete(id);
   connectRealtimeOrder(id);
  },2500);
  realtimeOrderRetryTimers.set(id,timer);
 };
 socket.onerror=()=>{try{socket.close()}catch{}};
}
function watchRealtimeOrders(ids,onUpdate){
 const token=state.token||'';
 if(!token){stopRealtimeOrders();return}
 if(realtimeOrderToken!==token){stopRealtimeOrders();realtimeOrderToken=token;}
 realtimeOrderCallback=onUpdate;
 const next=new Set((ids||[]).map(Number).filter(id=>Number.isInteger(id)&&id>0));
 for(const id of [...realtimeOrderIds]){
  if(!next.has(id)){
   realtimeOrderIds.delete(id);
   const timer=realtimeOrderRetryTimers.get(id);if(timer)clearTimeout(timer);
   realtimeOrderRetryTimers.delete(id);
   const socket=realtimeOrderSockets.get(id);if(socket){realtimeOrderSockets.delete(id);try{socket.close()}catch{}}
  }
 }
 for(const id of next){
  if(!realtimeOrderIds.has(id)){realtimeOrderIds.add(id);connectRealtimeOrder(id);}
 }
}
const $ = id => document.getElementById(id);
const state = {shops:[],token:localStorage.getItem('4yoo_token')||'', user:null, products:[], cart:[], addresses:[], address:null, category:'all', wishlist:[], authMode:'login'};
let heartWalletBalance=0;
let redeemHearts=false;
const money = n => '₹'+Number(n||0).toFixed(2);
const discountedPrice = p => {
 const base = Number(p?.selling_price || 0);
 const discount = Math.max(0, Math.min(100, Number(p?.discount_percent || 0)));
 return Number((base * (1 - discount / 100)).toFixed(2));
};
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const imageUrl = value => !value ? '' : (/^https?:\/\//i.test(value) ? value : API.replace(/\/api\/?$/,'')+(String(value).startsWith('/')?'':'/')+value);
function toast(message){const el=$('toast');el.textContent=message;el.style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.style.display='none',3200)}
function setMessage(id,message){if($(id))$(id).textContent=message||''}
function headers(){return state.token?{Authorization:'Bearer '+state.token}:{}}
async function api(path, options={}){
 const opts={...options,headers:{...headers(),...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}};
 let response;
 try{
  response=await fetch(API+path,opts);
 }catch(e){
  console.error('4YOO API network error:',path,e);
  throw Error('Unable to connect to 4YOO server. Check your internet connection and try again.');
 }
 const raw=await response.text();
 let data={};
 try{
  data=raw?JSON.parse(raw):{};
 }catch{
  console.error('4YOO non-JSON API response:',path,response.status,raw.slice(0,300));
  data={detail:response.status===429
   ?'Server temporarily unavailable (429). Please try again shortly.'
   :'Server returned an unexpected response. Please try again shortly.'};
 }
 if(!response.ok) throw Error(data.detail||data.message||`Request failed (${response.status})`);
 return data;
}
function openDialog(id){const d=$(id);if(d&&!d.open)d.showModal();if(id==='loginDialog'&&typeof window.ensure4YooMSG91==='function')window.ensure4YooMSG91().catch(()=>{})}
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d)d.close()}));
function requireLogin(){if(!state.token){openDialog('loginDialog');return false}return true}
function selectedAuthRole(){return $('authRole')?.value||'customer'}
function authRoleLabel(role){return role==='shop_owner'?'Shop Owner':role==='delivery_partner'?'Delivery Partner':'Customer'}
function renderRoleRegistrationFields(){
 const role=selectedAuthRole();
 const specific=role==='shop_owner'
  ? '<label>Owner name<input id="regOwnerName" type="text" autocomplete="name" minlength="2" maxlength="150" placeholder="Owner full name" required></label><label>Shop name<input id="regShopName" type="text" minlength="2" maxlength="150" placeholder="Your shop name" required></label><label>Shop address (optional)<textarea id="regAddress" maxlength="1000" placeholder="Shop address"></textarea></label>'
  : role==='delivery_partner'
   ? '<label>Full name<input id="regFullName" type="text" autocomplete="name" minlength="2" maxlength="150" placeholder="Your full name" required></label>'
   : '<label>Full name<input id="regName" type="text" autocomplete="name" minlength="2" maxlength="150" placeholder="Your name" required></label>';
 $('roleRegistrationFields').innerHTML=specific+
  '<label>Email address<input id="regEmail" type="email" autocomplete="email" placeholder="you@example.com" required></label>'+
  '<label>Phone number<input id="regPhone" type="tel" inputmode="numeric" maxlength="10" placeholder="10-digit mobile number" required></label>'+
  '<label>Create password<input id="regPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters" required></label>';
 $('finishRegister').textContent='Create '+authRoleLabel(role)+' account';
}
function setAuthMode(mode){
 state.authMode=mode;
 document.querySelectorAll('[data-auth]').forEach(b=>b.classList.toggle('active',b.dataset.auth===mode));
 $('emailLoginFields').hidden=mode!=='login';$('registerFields').hidden=mode!=='register';$('otpFields').hidden=mode!=='login';
 renderRoleRegistrationFields();
 $('loginMessage').textContent='';
}
$('authRole')?.addEventListener('change',()=>{
 msg91LoginReqId='';msg91RegistrationReqId='';
 window.fouryooRegistrationTicket='';window.fouryooRegistrationRole='';
 if($('otpCode'))$('otpCode').value='';
 if($('regOtp'))$('regOtp').value='';
 renderRoleRegistrationFields();
 setMessage('loginMessage','Role changed. Request a fresh OTP for '+authRoleLabel(selectedAuthRole())+'.');
});
renderRoleRegistrationFields();
document.querySelectorAll('[data-auth]').forEach(b=>b.onclick=()=>setAuthMode(b.dataset.auth));
function loginSuccess(data){
 if(!data.access_token)throw Error('Login response did not include an access token.');
 state.token=data.access_token;state.user=data.user||null;localStorage.setItem('4yoo_token',state.token);updateProfileButton();
 $('loginDialog').close();$('loginOpen').textContent='Logout';toast('Welcome to 4YOO');
 initActiveRole();
}

let activePortalRole = '';
let roleOrdersFallbackTimer = null;
const ALL_4YOO_ROLES = ['customer','shop_owner','delivery_partner'];
$('ordersDialog')?.addEventListener('close',()=>{
 if(activePortalRole==='customer'){
  stopRealtimeOrders();
  if(orderTrackingTimer){clearInterval(orderTrackingTimer);orderTrackingTimer=null;}
 }
});
function roleList(){ return ALL_4YOO_ROLES; }

async function uploadCommerceImage(file){
 if(!file)throw Error('Select an image first');
 const fd=new FormData();fd.append('file',file);
 const response=await fetch(API+'/uploads/product-image',{method:'POST',headers:headers(),body:fd});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(data.detail||'Image upload failed');
 return data.image_url;
}
function ensureCommercePanels(){
 let host=$('commercePanels');
 if(!host){host=document.createElement('div');host.id='commercePanels';$('roleOrders').insertAdjacentElement('afterend',host);}
 host.innerHTML=`
 <section id="ownerAdPanel" class="role-order" hidden style="margin-top:16px">
  <h3>Shop Advertisement Plans</h3><p class="muted">Your first banner gets 7 days free. After that: 1 Week ₹199 · 1 Month ₹699.</p>
  <form id="ownerAdForm" style="display:grid;gap:10px;max-width:620px">
   <label>Banner title<input id="ownerAdTitle" maxlength="150" required></label>
   <label>Description<textarea id="ownerAdDescription" maxlength="1000"></textarea></label>
   <label>Banner image<input id="ownerAdBanner" type="file" accept="image/*" required></label>
   <label>Target URL (optional)<input id="ownerAdTarget" type="url" placeholder="https://..."></label>
   <button class="btn btn-primary" type="submit">Create Advertisement</button><p id="ownerAdMessage" role="status"></p>
  </form>
  <div id="ownerAdList"></div>
  <form id="ownerAdPaymentForm" style="display:grid;gap:10px;max-width:620px;margin-top:16px" hidden>
   <h4>Renew / Promote Advertisement</h4>
   <label>Advertisement<select id="ownerAdPaymentSelect" required></select></label>
   <label>Plan<select id="ownerAdPlan"><option value="week">1 Week — ₹199</option><option value="month">1 Month — ₹699</option></select></label>
   <div id="ownerAdBusinessQr"></div>
   <label>UTR / Transaction ID<input id="ownerAdUtr" minlength="6" maxlength="100" required></label>
   <label>Payment screenshot<input id="ownerAdProof" type="file" accept="image/*" required></label>
   <button class="btn btn-primary" type="submit">Submit Payment for Verification</button><p id="ownerAdPaymentMessage" role="status"></p>
  </form>
 </section>
 <section id="deliveryCashPanel" class="role-order" hidden style="margin-top:16px">
  <h3>COD Cash Collections</h3><p id="deliveryCashBalance">Cash in Hand: ₹0.00</p><div id="deliveryBusinessQr"></div><div id="deliveryCashHistory"></div>
 </section>`;
 const ownerForm=$('ownerAdForm');
 if(ownerForm&&!ownerForm.dataset.bound){ownerForm.dataset.bound='1';ownerForm.addEventListener('submit',async e=>{
  e.preventDefault();const msg=$('ownerAdMessage');msg.textContent='Uploading banner…';
  try{const image_url=await uploadCommerceImage($('ownerAdBanner').files[0]);
   const result=await api('/ads/shop-owner',{method:'POST',body:JSON.stringify({title:$('ownerAdTitle').value.trim(),description:$('ownerAdDescription').value.trim()||null,image_url,target_url:$('ownerAdTarget').value.trim()||null})});
   const ad=result.ad||result;msg.textContent=result.message||'Advertisement created';$('ownerAdForm').reset();await loadOwnerCommerceAds(ad.id);
  }catch(err){msg.textContent=err.message;}
 });}
 const paymentForm=$('ownerAdPaymentForm');
 if(paymentForm&&!paymentForm.dataset.bound){paymentForm.dataset.bound='1';paymentForm.addEventListener('submit',async e=>{
  e.preventDefault();const msg=$('ownerAdPaymentMessage');msg.textContent='Uploading payment screenshot…';
  try{const proof=await uploadCommerceImage($('ownerAdProof').files[0]);
   const result=await api('/commerce/ads/payment',{method:'POST',body:JSON.stringify({ad_id:Number($('ownerAdPaymentSelect').value),plan_code:$('ownerAdPlan').value,utr_number:$('ownerAdUtr').value.trim(),payment_screenshot_url:proof})});
   msg.textContent=result.message||'Payment submitted';$('ownerAdPaymentForm').reset();await loadOwnerCommerceAds();
  }catch(err){msg.textContent=err.message;}
 });}
}
async function loadOwnerCommerceAds(preselect){
 try{
  const [ads,payments,settings]=await Promise.all([api('/ads/shop-owner'),api('/commerce/ads/shop-owner/payments'),api('/commerce/business-payment')]);
  const rows=Array.isArray(ads)?ads:[];const list=$('ownerAdList');
  list.innerHTML=rows.map(a=>`<article class="role-order"><b>${esc(a.title)}</b><p>Status: ${esc(a.status)} · ${a.is_active?'Active':'Inactive'}</p><p>Expires: ${esc(a.end_date||'Not scheduled')}</p></article>`).join('')||'<p>No advertisements yet.</p>';
  const select=$('ownerAdPaymentSelect');select.innerHTML=rows.map(a=>`<option value="${Number(a.id)}">${esc(a.title)} (#${Number(a.id)})</option>`).join('');
  if(preselect)select.value=String(preselect);
  const hasPaidReview=payments.some(p=>p.status==='submitted');
  $('ownerAdPaymentForm').hidden=!rows.length||hasPaidReview;
  $('ownerAdBusinessQr').innerHTML=settings.qr_image_url?`<img src="${esc(imageUrl(settings.qr_image_url))}" alt="4YOO Business UPI QR" style="width:190px;max-width:100%;display:block"><p>UPI ID: ${esc(settings.upi_id||'')}</p>`:'<p>4YOO Business QR is not configured yet. Please contact support.</p>';
 }catch(e){$('ownerAdMessage').textContent=e.message;}
}
async function loadDeliveryCashCommerce(){
 try{
  const [summary,settings]=await Promise.all([api('/commerce/delivery/cash-summary'),api('/commerce/business-payment')]);
  $('deliveryCashBalance').textContent='Cash in Hand: '+money(summary.cash_in_hand||0)+' (UPI excluded)';
  $('deliveryBusinessQr').innerHTML=settings.qr_image_url?`<h4>4YOO Business UPI QR</h4><img src="${esc(imageUrl(settings.qr_image_url))}" alt="4YOO Business QR" style="width:190px;max-width:100%"><p>UPI ID: ${esc(settings.upi_id||'')}</p>`:'<p>Business QR is not configured.</p>';
  const daily=summary.daily_totals||[],history=summary.history||[];$('deliveryCashHistory').innerHTML='<h4>Daily Tally</h4>'+(daily.map(x=>`<p>${esc(x.date)} · Cash ${money(x.cash)} · UPI ${money(x.upi)}</p>`).join('')||'<p>No daily totals yet.</p>')+'<h4>Collection History</h4>'+(history.map(x=>`<p>Order #${Number(x.sale_id)} · ${money(x.amount)} · ${esc(String(x.received_as).toUpperCase())} · ${x.settled?'Collected':'Pending'}</p>`).join('')||'<p>No collections yet.</p>');
 }catch(e){$('deliveryCashBalance').textContent=e.message;}
}
function showRolePortal(role){
 stopRealtimeOrders();
 if(roleOrdersFallbackTimer){clearInterval(roleOrdersFallbackTimer);roleOrdersFallbackTimer=null;}
 activePortalRole=role;
 const customer=role==='customer';
 $('rolePortal').hidden=customer;
 document.querySelector('main').hidden=!customer;
 document.querySelector('.footer').hidden=!customer;
 if(customer){initCustomer();return}
 $('roleTitle').textContent=role==='shop_owner'?'Shop Owner Dashboard':'Delivery Partner Dashboard';
 $('roleSubtitle').textContent=role==='shop_owner'?'Manage orders, products, inventory and offers.':'Go online, accept nearby pickups and complete deliveries.';
 $('roleNotice').textContent='';
 $('ownerProducts').hidden=role!=='shop_owner';
 ensureCommercePanels();
 $('ownerAdPanel').hidden=role!=='shop_owner';
 $('deliveryCashPanel').hidden=role!=='delivery_partner';
 if(role==='shop_owner'){initOwnerProductManagement();loadOwnerCommerceAds();}
 if(role==='delivery_partner')loadDeliveryCashCommerce();
 loadRoleOrders();
 roleOrdersFallbackTimer=setInterval(()=>{if(state.token&&activePortalRole!=='customer')loadRoleOrders()},15000);
 loadRoleNotifications();
 loadRoleFinance();
 if(roleNotificationTimer)clearInterval(roleNotificationTimer);
 roleNotificationTimer=setInterval(()=>{if(state.token&&activePortalRole!=='customer')loadRoleNotifications()},30000);
}
async function initActiveRole(){
 const roles=roleList();
 const current=String(state.user?.role||'customer').toLowerCase();
 const sel=$('activeRole');
 sel.innerHTML=roles.map(r=>`<option value="${esc(r)}">${r==='shop_owner'?'Shop Owner':r==='delivery_partner'?'Delivery Partner':'Customer'}</option>`).join('');
 const loginButton=$('loginOpen');
 if(loginButton?.parentElement && sel.parentElement!==loginButton.parentElement){
   loginButton.parentElement.insertBefore(sel,loginButton);
 }
 sel.classList.add('header-role-switch');
 sel.hidden=false;
 sel.value=roles.includes(current)?current:'customer';

 sel.onchange=async()=>{
  const target=sel.value;
  if(target===String(state.user?.role||'customer').toLowerCase()){
   showRolePortal(target);
   return;
  }
  sel.disabled=true;
  try{
   const data=await api('/auth/switch-role',{
    method:'POST',
    body:JSON.stringify({role:target})
   });
   if(!data.access_token)throw Error('Role switch response did not include an access token.');
   state.token=data.access_token;
   localStorage.setItem('4yoo_token',state.token);
   state.user=data.user||state.user;
   if(!state.user.role)state.user.role=target;
   if(!Array.isArray(state.user.roles))state.user.roles=roles;
   sel.value=target;
   showRolePortal(target);
   toast('Switched to '+(target==='shop_owner'?'Shop Owner':target==='delivery_partner'?'Delivery Partner':'Customer'));
  }catch(e){
   sel.value=String(state.user?.role||'customer').toLowerCase();
   toast(e.message||'Role switch failed');
  }finally{
   sel.disabled=false;
  }
 };
 $('roleRefresh').onclick=loadRoleOrders;
 $('roleRefreshNotifications').onclick=loadRoleNotifications;
 $('roleReadAll').onclick=markAllRoleNotificationsRead;
 $('roleHome').onclick=()=>{
  sel.value='customer';
  sel.dispatchEvent(new Event('change'));
 };
 showRolePortal(sel.value);
}

function profileValue(obj, keys){
 for(const key of keys){const value=obj?.[key];if(value!==undefined&&value!==null&&String(value).trim()!=='')return value}
 return '';
}
function profileRow(label,value){
 if(value===undefined||value===null||String(value).trim()==='')return '';
 return `<div class="profile-row"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
}
function profileSection(title,rows){
 const content=rows.filter(Boolean).join('');
 return content?`<section class="profile-section"><h3>${esc(title)}</h3>${content}</section>`:'';
}
function profileInput(label,name,value='',type='text',required=false,placeholder=''){
 const safe=esc(value??'');
 return `<label class="profile-edit-field">${esc(label)}<input name="${esc(name)}" type="${type}" value="${safe}" ${required?'required':''} placeholder="${esc(placeholder)}" autocomplete="off"></label>`;
}
function profileDocumentInput(label,id,existing){
 return `<label class="profile-edit-field profile-field-wide"><span>${esc(label)}</span><input id="${esc(id)}" type="file" accept="image/*" capture="environment"><small>${existing?'Document already uploaded. Choose a file to replace it.':'Required for admin verification. Choose an image from gallery or camera.'}</small><small class="muted" id="${esc(id)}Status">${existing?'Uploaded':'Not uploaded yet'}</small></label>`;
}
function profileSelect(label,name,value,options){
 return `<label class="profile-edit-field">${esc(label)}<select name="${esc(name)}">${options.map(x=>`<option value="${esc(x)}" ${String(value||'').toLowerCase()===x.toLowerCase()?'selected':''}>${esc(x||'Select')}</option>`).join('')}</select></label>`;
}
function profileMask(value){
 const v=String(value||'');
 return v.length>4?'••••••'+v.slice(-4):(v?'••••':'Not added');
}
async function openProfile(){
 if(!requireLogin())return;
 openDialog('profileDialog');
 const box=$('profileContent');
 box.innerHTML='<p class="muted">Loading your profile…</p>';
 try{
  const me=await api('/auth/me');
  state.user=me.user||me;
  const heartBox=$('heartWallet');
  if(heartBox){
   if(String(activePortalRole||state.user?.role||'customer').toLowerCase()==='customer'){heartBox.hidden=false;
    try{const wallet=await api('/customer/hearts');const tx=Array.isArray(wallet.transactions)?wallet.transactions:[];
     heartBox.innerHTML=`<h3>❤️ Heart Rewards</h3><div class="heart-wallet-balance">${Number(wallet.balance||0)} ❤️</div><p class="muted">Earn 1 Heart after each fully completed checkout. Redeem 10 Hearts for a ₹9 platform-fee waiver.</p>${tx.length?`<div class="heart-wallet-list">${tx.map(t=>`<div class="heart-wallet-row"><span>${esc(t.description||'Heart transaction')}<small>${esc(t.created_at?new Date(t.created_at).toLocaleString():'')}</small></span><b>${Number(t.hearts_delta)>0?'+':''}${Number(t.hearts_delta)} ❤️</b></div>`).join('')}</div>`:'<p class="muted">Your Heart activity will appear here.</p>'}`;
    }catch(e){heartBox.innerHTML='<h3>❤️ Heart Rewards</h3><p class="muted">Heart Wallet is temporarily unavailable.</p>';}
   }else{heartBox.hidden=true;}
  }
  const user=state.user||{};
  const role=String(activePortalRole||user.role||'customer').toLowerCase();
  const roleLabel=role==='shop_owner'?'Shop Owner':role==='delivery_partner'?'Delivery Partner':'Customer';
  let profile={}, payout={};
  // Payout accounts are available only to Shop Owners and Delivery Partners.
  if(role==='shop_owner'||role==='delivery_partner'){try{payout=await api('/payout-account/me')}catch(_){}}
  if(role==='shop_owner'){
   const r=await api('/shop-owner/profile');profile=r.profile||{};
  }else if(role==='delivery_partner'){
   try{profile=await api('/delivery/onboarding/profile')}catch(e){if(!/not found|404/i.test(String(e.message||'')))throw e;}
  }else{
   try{profile=await api('/customers/me')}catch(_){profile={};}
  }
  const accountNo=profile.bank_account_number||'';
  const commonEmail=profile.email||user.email||'';
  const commonPhone=profile.phone||profile.phone_number||user.phone_number||'';
  const displayName=profile.full_name||profile.name||profile.owner_name||user.name||'4YOO User';
  $('profileName').textContent=displayName;
  $('profileRole').textContent=roleLabel+' · Editable Profile';
  $('profileAvatar').textContent=(displayName.trim()[0]||'4').toUpperCase();
  let fields='';
  if(role==='customer'){
   try{await loadAddresses(false)}catch(e){console.warn('Customer delivery addresses unavailable:',e.message)}
   const deliveryAddress=state.address||null;
   const locationSection=`<section class="profile-section profile-delivery-location">
    <h3>Delivery Location</h3>
    ${deliveryAddress?`<div class="profile-row"><span>Address</span><b>${esc(deliveryAddress.address||'')}</b></div>
    <div class="profile-row"><span>City</span><b>${esc(deliveryAddress.city||'Not available')}</b></div>
    <div class="profile-row"><span>Pincode</span><b>${esc(deliveryAddress.pincode||'Not available')}</b></div>
    <div class="profile-row"><span>GPS Coordinates</span><b>${deliveryAddress.latitude!=null&&deliveryAddress.longitude!=null?esc(deliveryAddress.latitude+', '+deliveryAddress.longitude):'Not available'}</b></div>
    <div class="profile-row"><span>Address label</span><b>${esc(deliveryAddress.label||'Delivery address')}</b></div>`:'<p class="muted">No saved delivery location. Add your address to discover nearby shops.</p>'}
    <button type="button" class="btn btn-light full" id="profileManageLocation">📍 Manage Delivery Location</button>
   </section>`;
   fields=[
    locationSection,
    profileInput('Full name','name',profile.name||displayName,'text',true),
    profileInput('Mobile number','phone',commonPhone,'tel'),
    profileInput('Email address','email',commonEmail,'email'),
    profileInput('Address','address',profile.address||'','text')
   ].join('');
  }else if(role==='shop_owner'){
   fields=[
    profileInput('Shop name','shop_name',profile.shop_name||'','text',true),
    profileInput('Owner name','owner_name',profile.owner_name||displayName,'text',true),
    profileInput('Mobile number','phone',commonPhone,'tel'),
    profileInput('Shop address','address',profile.address||'','text',true),
    profileInput('City','city',profile.city||'','text',true),
    profileInput('Pincode','pincode',profile.pincode||'','text',true,'6-digit pincode'),
    '<h4 class="profile-subhead">KYC verification</h4>',
    profileSelect('KYC type','kyc_type',profile.kyc_type||'', ['','PAN Card','Aadhaar','Udyam']),
    profileInput('KYC number','kyc_number',profile.kyc_number||'','text',false,'PAN format: ABCDE1234F'),
    `<label class="profile-field profile-field-wide"><span>KYC document photo</span><input id="shopKycDocument" type="file" accept="image/*" capture="environment"><small>Choose from gallery or use camera. Image only, max 20 MB.</small><span id="shopKycUploadStatus" class="muted">${profile.kyc_document_url?'Document already uploaded':'No document uploaded'}</span></label>`,
    '<h4 class="profile-subhead">Bank & payout details</h4>',
    profileInput('Account holder name','bank_account_name',profile.bank_account_name||''),
    profileInput('Bank account number','bank_account_number','','password',false,accountNo?`Saved account ${profileMask(accountNo)} · Leave blank to keep`:'Enter bank account number'),
    profileInput('Confirm account number','confirm_bank_account_number','','password',false,'Re-enter new account number'),
    profileInput('Bank name','bank_name',profile.bank_name||''),
    profileInput('IFSC code','bank_ifsc',profile.bank_ifsc||''),
    profileInput('UPI ID','upi_id',payout.upi_id||'','text',false,'name@bank')
   ].join('');
  }else{
   fields=[
    profileInput('Full name','full_name',profile.full_name||displayName,'text',true),
    profileInput('Mobile number','phone',profile.phone||commonPhone,'tel'),
    profileInput('Address','address',profile.address||''),
    profileInput('City','city',profile.city||'','text',true),
    `<label class="profile-edit-field">Service Pincode<input name="pincode" type="text" value="${esc(profile.pincode||'')}" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" minlength="6" autocomplete="postal-code" required placeholder="Enter 6-digit service pincode"><small>Orders are shown only when shop city and pincode match your service area.</small></label>`,
    '<div class="profile-field-wide delivery-current-location"><button type="button" class="btn btn-light" id="deliveryUseCurrentLocation">◎ Use My Current Location</button><small id="deliveryLocationMessage" class="muted" role="status">Use GPS to fill your address and city automatically. Enter your registered 6-digit service pincode.</small></div>',
    profileSelect('Vehicle type','vehicle_type',profile.vehicle_type||'', ['','bike','scooter','bicycle','other']),
    profileInput('Vehicle number','vehicle_number',profile.vehicle_number||'','text',true,'Example: AP21AB1234'),
    '<h4 class="profile-subhead">Profile & vehicle photos</h4>',
    profileDocumentInput('Delivery partner profile photo','deliveryProfilePhoto',profile.profile_photo_url),
    profileDocumentInput('Vehicle photo','deliveryVehiclePhoto',profile.vehicle_photo_url),
    '<h4 class="profile-subhead">Identity verification documents</h4>',
    profileSelect('Primary identity document','kyc_type',profile.kyc_type||'Aadhaar', ['Aadhaar','PAN Card']),
    profileInput('Aadhaar last 4 digits','kyc_number',profile.kyc_number||'','text',false,'Enter only last 4 digits'),
    profileDocumentInput('Aadhaar front photo','deliveryIdDocument',profile.kyc_document_url),
    profileDocumentInput('Aadhaar back photo','deliveryAadhaarBackDocument',profile.aadhaar_back_document_url),
    profileInput('PAN number','pan_number',profile.pan_number||'','text',false,'ABCDE1234F'),
    profileDocumentInput('PAN card photo','deliveryPanDocument',profile.pan_document_url),
    '<h4 class="profile-subhead">Driving licence & vehicle RC</h4>',
    profileInput('Driving licence number','driving_license_number',profile.driving_license_number||''),
    profileDocumentInput('Driving licence front','deliveryDlDocument',profile.driving_license_document_url),
    profileDocumentInput('Driving licence back','deliveryDlBackDocument',profile.driving_license_back_document_url),
    profileDocumentInput('Vehicle RC front','deliveryRcDocument',profile.vehicle_registration_document_url),
    profileDocumentInput('Vehicle RC back','deliveryRcBackDocument',profile.vehicle_registration_back_document_url),
    profileInput('Emergency contact name','emergency_contact_name',profile.emergency_contact_name||''),
    profileInput('Emergency contact phone','emergency_contact_phone',profile.emergency_contact_phone||'','tel'),
    '<h4 class="profile-subhead">Bank & payout details</h4>',
    profileInput('Account holder name','bank_account_name',profile.bank_account_name||''),
    profileInput('Bank account number','bank_account_number','','password',false,accountNo?`Saved account ${profileMask(accountNo)} · Leave blank to keep`:'Enter bank account number'),
    profileInput('Confirm account number','confirm_bank_account_number','','password',false,'Re-enter new account number'),
    profileInput('Bank name','bank_name',profile.bank_name||''),
    profileInput('IFSC code','bank_ifsc',profile.bank_ifsc||''),
    profileInput('UPI ID','upi_id',payout.upi_id||'','text',false,'name@bank')
   ].join('');
  }
  const verificationStatus=(role==='shop_owner'||role==='delivery_partner')?`<section class="profile-section profile-verification-status"><h3>Verification status</h3><div class="profile-edit-grid"><div class="profile-row"><span>KYC status</span><b>${esc(profile.kyc_status||'pending')}</b></div><div class="profile-row"><span>Bank status</span><b>${esc(profile.bank_status||'pending')}</b></div><div class="profile-row"><span>${role==='shop_owner'?'Shop approval':'Delivery partner approval'}</span><b>${esc(profile.approval_status||'pending')}</b></div>${profile.rejection_reason?`<div class="profile-row profile-field-wide"><span>Admin remarks</span><b>${esc(profile.rejection_reason)}</b></div>`:''}</div></section>`:'';
  box.innerHTML=`<form id="profileEditForm" class="profile-edit-form">${verificationStatus}<section class="profile-section"><h3>Personal & ${roleLabel} details</h3><div class="profile-edit-grid">${fields}</div></section><input type="hidden" name="kyc_document_url" value="${esc(profile.kyc_document_url||'')}"><p class="profile-note">Bank account number is masked. Leave it blank to keep the existing number. Updating KYC/bank details may require fresh admin verification. Verification status refreshes whenever this profile is opened.</p><p id="profileEditMessage" class="form-message" role="status"></p><div class="profile-edit-actions"><button type="button" class="btn btn-light" id="profileCancelEdit">Cancel</button><button type="submit" class="btn btn-primary" id="profileSaveEdit">Save changes</button></div></form>`;
  if(role==='customer'){
   $('profileManageLocation')?.addEventListener('click',async()=>{
    $('profileDialog').close();
    try{await openAddressDialog()}catch(e){toast(e.message||'Unable to load delivery addresses')}
   });
  }
  if(role==='delivery_partner'){
   ['deliveryProfilePhoto','deliveryVehiclePhoto','deliveryIdDocument','deliveryAadhaarBackDocument','deliveryPanDocument','deliveryDlDocument','deliveryDlBackDocument','deliveryRcDocument','deliveryRcBackDocument'].forEach(id=>{
    const input=$(id),status=$(id+'Status');
    input?.addEventListener('change',()=>{
     if(status)status.textContent=input.files?.[0]?`Selected: ${input.files[0].name}`:'No new file selected';
    });
   });
   $('deliveryUseCurrentLocation').onclick=()=>{
    const button=$('deliveryUseCurrentLocation'),status=$('deliveryLocationMessage');
    if(!navigator.geolocation){status.textContent='Location is not supported by this browser.';return;}
    button.disabled=true;status.textContent='Detecting your current location…';
    navigator.geolocation.getCurrentPosition(async position=>{
     try{
      const {latitude,longitude}=position.coords;
      const response=await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}&zoom=18&addressdetails=1`,{headers:{'Accept':'application/json'}});
      if(!response.ok)throw Error('Unable to find your address. Please enter it manually.');
      const result=await response.json(),parts=result.address||{};
      const city=parts.city||parts.town||parts.village||parts.municipality||parts.suburb||parts.county||'';
      const address=result.display_name||[parts.road,parts.suburb,city,parts.state].filter(Boolean).join(', ');
      if(!address&&!city)throw Error('No address found for this location. Please enter it manually.');
      const addressInput=document.querySelector('#profileEditForm [name="address"]');
      const cityInput=document.querySelector('#profileEditForm [name="city"]');
      if(addressInput&&address)addressInput.value=address;
      if(cityInput&&city)cityInput.value=city;
      status.textContent=city?`Location detected: ${city}. Please verify and save.`:'Address detected. Please enter the city and save.';
     }catch(error){status.textContent=error.message||'Could not detect your address.'}
     finally{button.disabled=false}
    },error=>{
     const message=error.code===1?'Location permission denied. Allow location access in your browser settings.':error.code===2?'Current location is unavailable. Try again outdoors.':'Location request timed out. Please try again.';
     status.textContent=message;button.disabled=false;
    },{enableHighAccuracy:true,timeout:20000,maximumAge:60000});
   };
  }
  $('profileCancelEdit').onclick=()=>{$('profileDialog').close()};
  $('profileEditForm').onsubmit=async ev=>{
   ev.preventDefault();
   const form=ev.currentTarget,fd=new FormData(form),v=Object.fromEntries(fd.entries());
   const msg=$('profileEditMessage'),save=$('profileSaveEdit');
   const newAccount=v.bank_account_number.trim();
   if(newAccount && newAccount!==v.confirm_bank_account_number.trim()){msg.textContent='Bank account numbers do not match.';return;}
   if(!newAccount && v.confirm_bank_account_number.trim()){msg.textContent='Enter a new bank account number first.';return;}
   const pan=(v.kyc_number||'').trim().toUpperCase();
   if(role==='shop_owner' && v.kyc_type==='PAN Card' && pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)){msg.textContent='PAN must match ABCDE1234F format.';return;}
   const vehicleNumber=(v.vehicle_number||'').toUpperCase().replace(/[\s-]/g,'');
   if(role==='delivery_partner' && !/^\d{6}$/.test((v.pincode||'').trim())){msg.textContent='Enter a valid 6-digit service pincode.';return;}
   if(role==='delivery_partner' && (!/^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{1,4}$/.test(vehicleNumber) || vehicleNumber.length<9 || vehicleNumber.length>10)){msg.textContent='Enter a valid Indian vehicle number. Example: AP21AB1234';return;}
   if(role==='shop_owner' && newAccount && !/^[0-9]{9,18}$/.test(newAccount)){msg.textContent='Bank account number must contain 9–18 digits.';return;}
   const ifsc=(v.bank_ifsc||'').trim().toUpperCase();
   if(role==='shop_owner' && ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)){msg.textContent='Enter a valid 11-character IFSC code.';return;}
   save.disabled=true;msg.textContent='Saving profile…';
   try{
    const uploadedMedia={
     profile_photo_url:profile.profile_photo_url||'',
     vehicle_photo_url:profile.vehicle_photo_url||'',
     kyc_document_url:v.kyc_document_url||profile.kyc_document_url||'',
     aadhaar_back_document_url:profile.aadhaar_back_document_url||'',
     pan_document_url:profile.pan_document_url||'',
     driving_license_document_url:profile.driving_license_document_url||'',
     driving_license_back_document_url:profile.driving_license_back_document_url||'',
     vehicle_registration_document_url:profile.vehicle_registration_document_url||'',
     vehicle_registration_back_document_url:profile.vehicle_registration_back_document_url||''
    };
    const uploadProfileDocument=async(endpoint,file,label)=>{
     if(!file)return null;
     if(!file.type||!file.type.startsWith('image/'))throw Error(label+' must be an image file.');
     if(file.size>20*1024*1024)throw Error(label+' must be 20 MB or smaller.');
     const uploadData=new FormData();uploadData.append('file',file);
     const uploadResponse=await fetch(API+endpoint,{method:'POST',headers:headers(),body:uploadData});
     const uploadRaw=await uploadResponse.text();let uploadJson={};try{uploadJson=uploadRaw?JSON.parse(uploadRaw):{}}catch{}
     if(!uploadResponse.ok)throw Error(uploadJson.detail||label+' upload failed');
     if(!uploadJson.document_url)throw Error(label+' upload returned no document URL.');
     return uploadJson.document_url;
    };
    if(role==='shop_owner'){
     kycDocumentUrl=await uploadProfileDocument('/uploads/shop-owner-kyc-document',$('shopKycDocument')?.files?.[0],'KYC document')||kycDocumentUrl;
    }else if(role==='delivery_partner'){
     const deliveryUploads=[
      ['profile_photo_url','profile-photo','deliveryProfilePhoto','Profile photo'],
      ['vehicle_photo_url','vehicle-photo','deliveryVehiclePhoto','Vehicle photo'],
      ['kyc_document_url','id','deliveryIdDocument','Aadhaar front'],
      ['aadhaar_back_document_url','aadhaar-back','deliveryAadhaarBackDocument','Aadhaar back'],
      ['pan_document_url','pan','deliveryPanDocument','PAN card'],
      ['driving_license_document_url','driving-license','deliveryDlDocument','Driving licence front'],
      ['driving_license_back_document_url','driving-license-back','deliveryDlBackDocument','Driving licence back'],
      ['vehicle_registration_document_url','vehicle-registration','deliveryRcDocument','Vehicle RC front'],
      ['vehicle_registration_back_document_url','vehicle-registration-back','deliveryRcBackDocument','Vehicle RC back']
     ];
     for(const [field,type,inputId,label] of deliveryUploads){
      uploadedMedia[field]=await uploadProfileDocument('/uploads/delivery-partner-document/'+type,$(inputId)?.files?.[0],label)||uploadedMedia[field];
     }
    }
    if(role==='customer'){
     await api('/customers/me',{method:'PUT',body:JSON.stringify({name:v.name,phone:v.phone||null,email:v.email||null,address:v.address||null})});
    }else if(role==='shop_owner'){
     const payload={...profile,shop_name:v.shop_name,owner_name:v.owner_name,phone:v.phone||null,address:v.address,city:v.city,pincode:v.pincode,kyc_type:v.kyc_type||null,kyc_number:pan||null,kyc_document_url:kycDocumentUrl||null,bank_account_name:v.bank_account_name||null,bank_account_number:newAccount||accountNo||null,bank_ifsc:ifsc||null,bank_name:v.bank_name||null};
     await api('/shop-owner/profile',{method:'POST',body:JSON.stringify(payload)});
    }else{
     const aadhaarLast4=(v.kyc_number||'').trim();
     const panNumber=(v.pan_number||'').trim().toUpperCase();
     if(aadhaarLast4&&!/^\d{4}$/.test(aadhaarLast4)){msg.textContent='Enter only the last 4 Aadhaar digits.';return;}
     if(panNumber&&!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber)){msg.textContent='PAN must match ABCDE1234F format.';return;}
     const payload={...profile,full_name:v.full_name,phone:v.phone||null,address:v.address||null,city:v.city.trim(),pincode:v.pincode.trim(),vehicle_type:v.vehicle_type||null,vehicle_number:vehicleNumber,kyc_type:v.kyc_type||null,kyc_number:aadhaarLast4||null,pan_number:panNumber||null,...uploadedMedia,driving_license_number:v.driving_license_number||null,emergency_contact_name:v.emergency_contact_name||null,emergency_contact_phone:v.emergency_contact_phone||null,bank_account_name:v.bank_account_name||null,bank_account_number:newAccount||accountNo||null,bank_ifsc:ifsc||null,bank_name:v.bank_name||null};
     await api('/delivery/onboarding/profile',{method:'POST',body:JSON.stringify(payload)});
    }
    if((role==='shop_owner'||role==='delivery_partner') && v.upi_id.trim()){
     await api('/payout-account/me/upi',{method:'PUT',body:JSON.stringify({upi_id:v.upi_id.trim()})});
    }
    toast('Profile updated successfully');
    await openProfile();
   }catch(err){msg.textContent=err.message||'Unable to save profile';}
   finally{save.disabled=false;}
  };
 }catch(e){
  box.innerHTML=`<p class="form-message">${esc(e.message||'Unable to load profile')}</p>`;
 }
}
$('profileOpen')?.addEventListener('click',openProfile);
$('profileRefresh')?.addEventListener('click',openProfile);
$('profileLogout')?.addEventListener('click',()=>{ $('profileDialog').close(); logout(); });
function updateProfileButton(){
 const button=$('profileOpen');
 if(button)button.hidden=!state.token;
}

async function roleAction(path,method='POST',body){
 return api(path,{method,body:body?JSON.stringify(body):undefined});
}
function roleCard(title,subtitle,body,buttons=''){
 return `<article class="role-order"><h3>${esc(title)}</h3><span class="status-pill">${esc(subtitle)}</span>${body}<div class="order-buttons">${buttons}</div></article>`;
}


function financePanel(){
 const old=$('roleFinance');
 if(old)return old;
 const box=document.createElement('section');
 box.id='roleFinance';
 box.className='role-finance-panel';
 const orders=$('roleOrders');
 if(orders)orders.insertAdjacentElement('beforebegin',box);
 return box;
}
async function loadRoleFinance(){
 if(!state.token||activePortalRole==='customer')return;
 const box=financePanel();
 if(!box)return;
 box.innerHTML='<p>Loading earnings…</p>';
 try{
  if(activePortalRole==='shop_owner'){
   const [e,status]=await Promise.all([
    api('/shop-owner/earnings'),
    api('/shop-owner/shop-status')
   ]);
   box.innerHTML=`<h3>Shop Overview</h3>
    <p><b>Total Earnings:</b> ${money(e.total_earnings)}</p>
    <p><b>Pending Settlement:</b> ${money(e.pending_settlement)}</p>
    <p><b>Settled:</b> ${money(e.settled_amount)}</p>
    <p><b>Total Orders:</b> ${Number(e.total_orders||0)}</p>
    <p>Shop status: <b>${status.is_open?'Open':'Closed'}</b></p>
    <button class="btn btn-primary" id="shopStatusToggle">${status.is_open?'Close Shop':'Open Shop'}</button>
    <h4>Recent Earnings</h4>
    ${(e.earnings||[]).slice(0,10).map(x=>`<p>Order #${Number(x.sale_id)} · ${money(x.shop_owner_earning)} · ${String(x.status||'').replaceAll('_',' ')}</p>`).join('')||'<p>No earnings yet.</p>'}`;
   $('shopStatusToggle').onclick=async()=>{
    try{
     await api('/shop-owner/shop-status',{method:'PATCH',body:JSON.stringify({is_open:!status.is_open})});
     toast('Shop status updated');
     loadRoleFinance();
    }catch(err){toast(err.message)}
   };
  }else{
   const e=await api('/delivery/earnings');
   box.innerHTML=`<h3>Delivery Earnings</h3>
    <p><b>Total Earnings:</b> ${money(e.total_earnings)}</p>
    <p><b>Pending Settlement:</b> ${money(e.pending_settlement)}</p>
    <p><b>Settled:</b> ${money(e.settled_amount)}</p>
    <p><b>Total Deliveries:</b> ${Number(e.total_deliveries||0)}</p>
    <h4>Recent Deliveries</h4>
    ${(e.earnings||[]).slice(0,10).map(x=>`<p>${esc(x.invoice_number||('#'+x.sale_id))} · ${money(x.partner_earning)} · ${esc(x.status||'')}</p>`).join('')||'<p>No earnings yet.</p>'}`;
  }
 }catch(err){
  box.innerHTML=`<p>Dashboard information unavailable: ${esc(err.message)}</p><button class="btn btn-light" id="financeRetry">Retry</button>`;
  $('financeRetry').onclick=loadRoleFinance;
 }
}

let roleNotificationTimer=null;
async function loadRoleNotifications(){
 const box=$('roleNotifications');
 if(!box||!state.token)return;
 try{
  const result=await api('/notifications');
  const rows=Array.isArray(result.data)?result.data:[];
  $('roleUnreadCount').textContent=String(Number(result.unread_count)||0);
  box.innerHTML=rows.length?rows.slice(0,15).map(n=>`<article class="role-notification ${n.is_read?'read':'unread'}"><div><b>${esc(n.title||'4YOO Notification')}</b><p>${esc(n.message||'')}</p><small>${esc(n.created_at||'')}</small></div>${n.is_read?'':'<button class="btn btn-light" data-notification-read="'+Number(n.id)+'">Mark read</button>'}</article>`).join(''):'<p class="muted">No notifications yet.</p>';
  box.querySelectorAll('[data-notification-read]').forEach(b=>b.onclick=async()=>{
   try{await api('/notifications/'+Number(b.dataset.notificationRead)+'/read',{method:'PUT'});await loadRoleNotifications()}catch(e){toast(e.message)}
  });
 }catch(e){box.innerHTML=`<p class="muted">Notifications unavailable: ${esc(e.message)}</p>`}
}
async function markAllRoleNotificationsRead(){
 try{await api('/notifications/read-all',{method:'PUT'});await loadRoleNotifications();toast('Notifications marked as read')}catch(e){toast(e.message)}
}


async function compressOwnerProductImage(file){
 if(!file || !file.type || !file.type.startsWith('image/'))throw Error('Please choose a valid image file.');
 if(file.size<=350*1024)return file;
 if(!('createImageBitmap' in window))return file;
 const bitmap=await createImageBitmap(file);
 const maxSide=1600,scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
 if(!blob)return file;
 const base=(file.name||'product').replace(/\.[^.]+$/,'');
 return new File([blob],base+'.jpg',{type:'image/jpeg',lastModified:Date.now()});
}
function initOwnerProductPhotoPicker(){
 const form=$('ownerProductForm');if(!form||form.dataset.photoPickerReady==='1')return;form.dataset.photoPickerReady='1';
 const gallery=$('ownerProductImage'),camera=$('ownerProductCamera'),preview=$('ownerProductImagePreview'),img=$('ownerProductPreviewImg'),name=$('ownerProductImageName');
 const show=file=>{if(!file)return;const url=URL.createObjectURL(file);if(img.dataset.objectUrl)URL.revokeObjectURL(img.dataset.objectUrl);img.src=url;img.dataset.objectUrl=url;name.textContent=file.name||'Product photo';preview.hidden=false;};
 const assign=file=>{if(!file)return;const dt=new DataTransfer();dt.items.add(file);gallery.files=dt.files;show(file);};
 const stopStream=()=>{if(cameraDialog._stream){cameraDialog._stream.getTracks().forEach(t=>t.stop());cameraDialog._stream=null;}};
 const cameraDialog=document.createElement('dialog');
 cameraDialog.id='ownerLiveCameraDialog';
 cameraDialog.style.cssText='border:0;border-radius:18px;padding:18px;width:min(94vw,560px);max-width:560px;box-shadow:0 20px 70px #0006';
 cameraDialog.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px"><b>Take product photo</b><button type="button" data-camera-close aria-label="Close camera" style="font-size:24px;border:0;background:transparent;cursor:pointer">×</button></div><video id="ownerLiveCameraVideo" autoplay playsinline muted style="display:block;width:100%;max-height:65vh;object-fit:contain;background:#111;border-radius:12px"></video><p id="ownerLiveCameraMessage" role="status" style="font-size:14px"></p><div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px"><button type="button" data-camera-close class="btn btn-light">Cancel</button><button type="button" id="ownerCapturePhoto" class="btn btn-primary">Capture Photo</button></div>';
 document.body.appendChild(cameraDialog);
 const video=cameraDialog.querySelector('#ownerLiveCameraVideo'),message=cameraDialog.querySelector('#ownerLiveCameraMessage'),capture=cameraDialog.querySelector('#ownerCapturePhoto');
 const closeCamera=()=>{stopStream();if(cameraDialog.open)cameraDialog.close();};
 cameraDialog.querySelectorAll('[data-camera-close]').forEach(b=>b.onclick=closeCamera);
 cameraDialog.addEventListener('cancel',stopStream);
 $('ownerTakePhoto').onclick=async()=>{
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){message.textContent='Live camera is not supported here. Use Choose from Gallery.';cameraDialog.showModal();return;}
  message.textContent='Requesting camera permission…';cameraDialog.showModal();
  try{
   let stream;
   try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:1200}},audio:false});}
   catch(firstError){stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});}
   cameraDialog._stream=stream;video.srcObject=stream;await video.play();message.textContent='Camera ready. Position the product and capture.';
  }catch(error){message.textContent=(error.name==='NotAllowedError'?'Camera permission denied. Allow camera access in browser settings. ':error.name==='NotFoundError'?'No camera was found on this device. ':'Could not open camera: ')+(error.message||'Use Choose from Gallery.');}
 };
 capture.onclick=()=>{
  if(!video.videoWidth||!video.videoHeight){message.textContent='Camera is not ready yet.';return;}
  const canvas=document.createElement('canvas'),scale=Math.min(1,1600/Math.max(video.videoWidth,video.videoHeight));
  canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
  canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
  canvas.toBlob(blob=>{
   if(!blob){message.textContent='Could not capture photo. Please try again.';return;}
   const file=new File([blob],'4yoo-product-'+Date.now()+'.jpg',{type:'image/jpeg',lastModified:Date.now()});
   assign(file);closeCamera();
  },'image/jpeg',0.86);
 };
 $('ownerChoosePhoto').onclick=()=>gallery.click();
 camera.onchange=()=>{if(camera.files&&camera.files[0])assign(camera.files[0]);camera.value='';};
 gallery.onchange=()=>{if(gallery.files&&gallery.files[0])show(gallery.files[0]);};
 $('ownerRemovePhoto').onclick=()=>{gallery.value='';camera.value='';preview.hidden=true;img.removeAttribute('src');if(img.dataset.objectUrl){URL.revokeObjectURL(img.dataset.objectUrl);delete img.dataset.objectUrl;}};
}

async function uploadOwnerProductImage(file){
 if(!file)return null;
 const fd=new FormData();fd.append('file',file);
 const response=await fetch(API+'/uploads/product-image',{method:'POST',headers:headers(),body:fd});
 const raw=await response.text();let data={};
 try{data=raw?JSON.parse(raw):{}}catch{data={detail:raw}}
 if(!response.ok)throw Error(data.detail||'Product image upload failed');
 if(!data.image_url)throw Error('Image upload did not return an image URL');
 return data.image_url;
}
async function loadOwnerProducts(){
 const grid=$('ownerProductsGrid'),notice=$('ownerProductsNotice');
 if(!grid||activePortalRole!=='shop_owner')return;
 notice.textContent='Loading your products…';
 try{
  const rows=await api('/products');
  notice.textContent=rows.length?`${rows.length} product(s) in your inventory.`:'No products yet. Use Add Product to create your first listing.';
  grid.innerHTML=rows.map(p=>`<article class="owner-product-card">
   <div class="owner-product-photo">${p.image_url?`<img src="${esc(imageUrl(p.image_url))}" alt="${esc(p.name)}" loading="lazy" onerror="this.style.display='none'">`:'<span>📦</span>'}</div>
   <div class="owner-product-info"><span class="status-pill">${esc(p.category||'General')}</span><h3>${esc(p.name)}</h3>
   <p>${esc(p.description||'')}</p><b>${money(p.selling_price)}</b> <small>Cost: ${money(p.cost_price)}</small>
   <p>Stock: <b>${Number(p.stock_quantity)||0}</b> ${Number(p.stock_quantity)<=5?'<span class="low-stock-badge">Low stock</span>':''} · Discount: ${Number(p.discount_percent)||0}%</p>
   ${p.offer_active?`<p class="owner-active-offer">Offer: ${esc(p.offer_title||'Active')}</p>`:''}
   <div class="owner-product-actions"><button class="btn btn-light" data-product-edit="${Number(p.id)}">Edit</button><button class="btn btn-light" data-product-stock="${Number(p.id)}">Update Stock</button><button class="btn btn-light" data-product-delete="${Number(p.id)}">Delete</button></div></div>
  </article>`).join('');
  grid.querySelectorAll('[data-product-edit]').forEach(b=>b.onclick=()=>editOwnerProduct(Number(b.dataset.productEdit)));
  grid.querySelectorAll('[data-product-stock]').forEach(b=>b.onclick=()=>updateOwnerStock(Number(b.dataset.productStock)));
  grid.querySelectorAll('[data-product-delete]').forEach(b=>b.onclick=()=>deleteOwnerProduct(Number(b.dataset.productDelete)));
 }catch(e){notice.textContent=e.message;grid.innerHTML=''}
}
async function editOwnerProduct(id){
 try{
  const p=await api('/products/'+id),f=$('ownerProductForm');
  f.reset();f.hidden=false;
  f.elements.product_id.value=p.id;
  for(const key of ['name','category','sku','selling_price','cost_price','stock_quantity','discount_percent','description','offer_title','offer_description']){
   if(f.elements[key])f.elements[key].value=p[key]??(key==='discount_percent'?0:'');
  }
  f.elements.offer_active.checked=!!p.offer_active;
  $('ownerProductFormTitle').textContent='Edit Product';
  $('saveOwnerProduct').textContent='Update Product';
  f.scrollIntoView({behavior:'smooth',block:'start'});
 }catch(e){toast(e.message)}
}
async function updateOwnerStock(id){
 const change=prompt('Enter stock change. Use positive number to add, negative to reduce:');
 if(change===null)return;
 if(!/^-?\d+$/.test(change)||Number(change)===0){toast('Enter a non-zero whole number');return}
 try{
  await api(`/products/${id}/stock?quantity=${encodeURIComponent(change)}`,{method:'PATCH'});
  toast('Stock updated');await loadOwnerProducts();
 }catch(e){toast(e.message)}
}
async function deleteOwnerProduct(id){
 if(!confirm('Delete this product? This action cannot be undone.'))return;
 try{await api('/products/'+id,{method:'DELETE'});toast('Product deleted');await loadOwnerProducts()}
 catch(e){toast(e.message)}
}
function initOwnerProductManagement(){
 const section=$('ownerProducts');
 initOwnerProductPhotoPicker();
 if(!section)return;
 section.hidden=false;
 $('showProductForm').onclick=()=>{
  const f=$('ownerProductForm');f.reset();f.elements.product_id.value='';
  $('ownerProductFormTitle').textContent='Add New Product';
  $('saveOwnerProduct').textContent='Save Product';
  $('ownerProductMessage').textContent='';
  f.hidden=false;f.scrollIntoView({behavior:'smooth',block:'start'});
 };
 $('cancelProductForm').onclick=()=>{$('ownerProductForm').hidden=true};
 $('ownerProductForm').onsubmit=async e=>{
  e.preventDefault();
  const f=e.currentTarget,fd=new FormData(f),id=String(fd.get('product_id')||'');
  const btn=$('saveOwnerProduct');btn.disabled=true;
  $('ownerProductMessage').textContent='Saving product…';
  try{
   let image_url=null;
   const file=f.elements.product_image.files[0];
   if(file){const optimizedFile=await compressOwnerProductImage(file);image_url=await uploadOwnerProductImage(optimizedFile);}
   const payload={
    name:String(fd.get('name')).trim(),
    category:String(fd.get('category')).trim(),
    sku:String(fd.get('sku')||'').trim()||null,
    description:String(fd.get('description')||'').trim()||null,
    selling_price:Number(fd.get('selling_price')),
    cost_price:Number(fd.get('cost_price')),
    stock_quantity:Number(fd.get('stock_quantity')),
    discount_percent:Number(fd.get('discount_percent')||0),
    offer_title:String(fd.get('offer_title')||'').trim()||null,
    offer_description:String(fd.get('offer_description')||'').trim()||null,
    offer_active:f.elements.offer_active.checked
   };
   if(image_url)payload.image_url=image_url;
   if(id){
    const existing=await api('/products/'+id);
    if(!image_url)payload.image_url=existing.image_url||null;
    await api('/products/'+id,{method:'PUT',body:JSON.stringify(payload)});
   }else{
    if(!image_url)payload.image_url=null;
    await api('/products',{method:'POST',body:JSON.stringify(payload)});
   }
   f.hidden=true;f.reset();toast(id?'Product updated':'Product added successfully');
   await loadOwnerProducts();
  }catch(err){$('ownerProductMessage').textContent=err.message;toast(err.message)}
  finally{btn.disabled=false}
 };
 loadOwnerProducts();
}

function ensureOwnerOrdersToolbar(){
 if(activePortalRole!=='shop_owner')return;
 const host=$('roleOrders');
 if(!host || document.getElementById('ownerMyOrdersToolbar'))return;
 const bar=document.createElement('section');
 bar.id='ownerMyOrdersToolbar';
 bar.style.cssText='display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:12px 0;padding:10px 0;border-bottom:1px solid var(--border,#e5e7eb)';
 bar.innerHTML='<div><h3 style="margin:0">My Orders</h3><small class="muted">Track orders from acceptance to delivery.</small></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-primary" id="ownerMyOrdersOpen">My Orders</button><button type="button" class="btn btn-light" id="ownerMyOrdersRefresh">Refresh Orders</button></div>';
 host.parentElement.insertBefore(bar,host);
 document.getElementById('ownerMyOrdersOpen').addEventListener('click',()=>{host.scrollIntoView({behavior:'smooth',block:'start'});loadRoleOrders();});
 document.getElementById('ownerMyOrdersRefresh').addEventListener('click',loadRoleOrders);
}
function ownerOrderProgress(shopStatus,deliveryStatus){
 const steps=[['pending','Order Received'],['accepted','Accepted by Shop'],['preparing','Preparing'],['ready_for_pickup','Ready for Dispatch'],['assigned','Delivery Partner Assigned'],['picked_up','Picked Up'],['out_for_delivery','Out for Delivery'],['delivered','Delivered']];
 const ss=String(shopStatus||'pending').toLowerCase(), ds=String(deliveryStatus||'pending').toLowerCase();
 let current=ds!=='pending'?ds:ss;
 let active=steps.findIndex(x=>x[0]===current);
 if(active<0)active=0;
 if(ss==='accepted'&&ds==='pending')active=1;
 if(ss==='preparing'&&ds==='pending')active=2;
 if(ss==='ready_for_pickup'&&ds==='pending')active=3;
 return '<ol class="owner-order-progress" style="list-style:none;padding:0;margin:12px 0;display:grid;gap:7px">'+steps.map((x,i)=>'<li style="display:flex;gap:9px;align-items:center"><span style="display:inline-grid;place-items:center;width:24px;height:24px;flex:0 0 24px;border-radius:50%;border:1px solid '+(i<=active?'#16834a':'#aab2bd')+';background:'+(i<=active?'#e7f6ed':'transparent')+'">'+(i<active?'✓':(i+1))+'</span><span style="font-weight:'+(i===active?'700':'400')+'">'+x[1]+'</span></li>').join('')+'</ol>';
}
async function loadRoleOrders(){
 if(!state.token||activePortalRole==='customer')return;
 ensureOwnerOrdersToolbar();
 $('roleOrders').innerHTML='<div class="notice">Loading orders…</div>';
 try{
  let realtimeIds=[];
  if(activePortalRole==='shop_owner'){
   const rows=await api('/delivery/orders/shop-owner');
   realtimeIds=rows.map(o=>Number(o.sale_id)).filter(id=>Number.isInteger(id)&&id>0);
   $('roleOrders').innerHTML=rows.length?rows.map(o=>{
    const id=Number(o.sale_id),status=String(o.shop_order_status||'pending').toLowerCase();
    let action='';
    if(status==='pending')action=`<button class="btn btn-primary" data-role-action="accept" data-id="${id}">Accept Order</button>`;
    else if(status==='accepted')action=`<button class="btn btn-primary" data-role-action="preparing" data-id="${id}">Start Preparing</button>`;
    else if(status==='preparing')action=`<button class="btn btn-primary" data-role-action="ready" data-id="${id}">Ready for Pickup</button>`;
    const items=(o.items||[]).map(it=>`<div class="role-product-row">${it.image_url?`<img src="${esc(it.image_url)}" alt="${esc(it.product_name||'Product')}" loading="lazy" onerror="this.style.display='none'">`:'<div class="role-product-placeholder">📦</div>'}<div><b>${esc(it.product_name||'Product')}</b><p>Qty: ${Number(it.quantity)||0} × ${money(it.unit_price)}</p><small>Subtotal: ${money(it.subtotal)}</small></div></div>`).join('');
    const ds=String(o.delivery_status||'pending').toLowerCase(); const trackingLink=(o.delivery_latitude!=null&&o.delivery_longitude!=null&&['picked_up','out_for_delivery','delivered'].includes(ds))?`<a class="btn btn-light" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.delivery_latitude+','+o.delivery_longitude)}">View delivery location</a>`:''; const details=`<p>Invoice: ${esc(o.invoice_number||('#'+id))}</p><p>Customer: ${esc(o.customer_name||'Customer')}</p><p>Phone: ${esc(o.customer_phone||'Not available')}</p><p>Delivery address: ${esc(o.delivery_address||'—')}</p><p>Payment: ${esc(o.payment_method||'—')}</p><p>Subtotal: ${money(o.subtotal)} · GST: ${money(o.gst_amount)} · Delivery: ${money(o.delivery_fee)}</p><h4>Products</h4><div class="role-product-list">${items||'<p>Product details unavailable</p>'}</div><h3>Total: ${money(o.total_amount)}</h3><h4>Order progress</h4>${ownerOrderProgress(status,ds)}<p>Shop status: ${esc(status.replaceAll('_',' '))} · Delivery status: ${esc(ds.replaceAll('_',' '))}</p>${trackingLink}<p class="muted">Order status refreshes automatically. Rider live GPS appears only when current coordinates are provided by the backend.</p>`;
    return roleCard('Order #'+id,status.replaceAll('_',' '),details,action);
   }).join(''):'<div class="notice">No shop orders found yet.</div>';
  }else{
   const profile=await api('/delivery/profile').catch(()=>null);
   let rows=[];
   try{rows=await api('/delivery/orders/my')}catch(e){if(!String(e.message).includes('404'))throw e}
   realtimeIds=rows.map(o=>Number(o.sale_id)).filter(id=>Number.isInteger(id)&&id>0);
   let available=[];
   let availableError='';
   try{available=await api('/delivery/orders/available')}
   catch(e){availableError=String(e.message||'Unable to load available deliveries')}
   const onlineButton=profile?.is_online
    ?'<button class="btn btn-light" data-role-action="offline">Go Offline</button>'
    :'<button class="btn btn-primary" data-role-action="online">Go Online</button>';
   let cards=[`<article class="role-order delivery-availability-card"><h3>Delivery Partner Availability</h3><p><b>Status:</b> <span class="status-pill">${profile?.is_online?'ONLINE':'OFFLINE'}</span></p><p class="muted">${profile?.is_online?'You can receive eligible orders matching your registered service city and exact 6-digit pincode.':'Go online to see available delivery requests.'}</p><div class="order-buttons">${onlineButton}<button class="btn btn-light" type="button" data-role-action="refresh-delivery">Refresh Deliveries</button></div></article>`];
   if(availableError){
    cards.push(`<article class="role-order"><h3>Available Deliveries</h3><p class="notice">${esc(availableError)}</p></article>`);
   }else if(profile?.is_online && !available.length){
    cards.push('<article class="role-order"><h3>Available Deliveries</h3><p>No eligible orders are available in your registered city right now. This list refreshes automatically.</p></article>');
   }
   for(const o of available){
    const id=Number(o.sale_id);
    cards.push(roleCard('Pickup #'+id,'Ready for pickup',`<p>Invoice: ${esc(o.invoice_number||('#'+id))}</p><p>Total: ${money(o.total_amount)}</p><div class="address-box"><b>Shop pickup address</b><p>Accept this delivery to load the assigned shop address and map.</p></div>`,`<button class="btn btn-primary" data-role-action="delivery-accept" data-id="${id}">Accept Delivery</button><button class="btn btn-light" data-role-action="delivery-reject" data-id="${id}">Reject</button>`));
   }
   for(const o of rows){
    const id=Number(o.sale_id),s=String(o.delivery_status||'assigned').toLowerCase();
    const picked=['picked_up','out_for_delivery','delivered'].includes(s);
    const shop=`<div class="address-box"><b>Pickup from ${esc(o.shop_name||'Shop')}</b><p>${esc(o.shop_address||'Shop address unavailable')}</p>${o.shop_latitude&&o.shop_longitude?`<a class="btn btn-light" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(o.shop_latitude+','+o.shop_longitude)}&travelmode=driving">Navigate to shop pickup</a>`:''}</div>`;
    const customer=picked?`<div class="address-box"><b>Customer delivery location</b><p>${esc(o.delivery_address||'Customer address is not available from the server response.')}</p>${o.delivery_latitude&&o.delivery_longitude?`<a class="btn btn-primary" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(o.delivery_latitude+','+o.delivery_longitude)}&travelmode=driving">Navigate to customer</a>`:''}</div>`:'<div class="address-box"><b>Customer location hidden</b><p>Customer address appears only after you confirm pickup.</p></div>';
    let action='';
    if(s==='assigned')action=`<button class="btn btn-primary" data-role-action="picked_up" data-id="${id}">Confirm Pickup</button>`;
    else if(s==='picked_up')action=`<button class="btn btn-primary" data-role-action="out_for_delivery" data-id="${id}">Start Delivery</button>`;
    else if(s==='out_for_delivery')action=`<button class="btn btn-primary" data-role-action="delivery-otp" data-id="${id}">Send Delivery OTP</button><button class="btn btn-light" data-role-action="delivered" data-id="${id}">Mark Delivered (OTP required)</button>`;
    cards.push(roleCard('Order #'+id,s.replaceAll('_',' '),`<p>${esc(o.invoice_number||'')}</p>${shop}${customer}`,action));
   }
   $('roleOrders').innerHTML=cards.join('');
  }
  watchRealtimeOrders(realtimeIds,()=>loadRoleOrders());
  $('roleOrders').querySelectorAll('[data-role-action]').forEach(b=>b.onclick=()=>runRoleAction(b.dataset.roleAction,b.dataset.id));
 }catch(e){$('roleOrders').innerHTML=`<div class="notice">${esc(e.message)}</div>`}
}
async function runRoleAction(action,id){
 try{
  if(action==='online')await roleAction('/delivery/online');
  else if(action==='offline')await roleAction('/delivery/offline');
  else if(action==='refresh-delivery'){await loadRoleOrders();return;}
  else if(action==='accept')await roleAction(`/shop-owner/orders/${id}/accept`);
  else if(action==='preparing')await roleAction(`/shop-owner/orders/${id}/preparing`);
  else if(action==='ready')await roleAction(`/shop-owner/orders/${id}/ready`);
  else if(action==='delivery-accept')await roleAction(`/delivery/orders/${id}/accept`);
  else if(action==='delivery-reject'){if(!confirm('Reject this delivery request?'))return;await roleAction(`/delivery/orders/${id}/reject`);}
  else if(['picked_up','out_for_delivery'].includes(action))await roleAction(`/delivery/orders/${id}/status`,'PATCH',{status:action});
  else if(action==='delivery-otp'){const r=await roleAction(`/delivery/orders/${id}/delivery-otp`);toast(r.message||'Delivery OTP sent to customer');}
  else if(action==='delivered'){
   const order=(window.__fouryooDeliveryOrders||[]).find(x=>Number(x.sale_id)===Number(id))||{};
   const method=String(order.payment_method||'').toLowerCase().replaceAll(' ','_');
   const isCod=['cod','cash','cash_on_delivery'].includes(method);
   let mode=null;
   if(isCod){
    const payment=prompt('Payment received as? Type CASH or UPI:','CASH');
    if(!payment)return;
    mode=payment.trim().toLowerCase();if(!['cash','upi'].includes(mode))throw Error('Enter CASH or UPI.');
    if(mode==='upi'){
     const settings=await api('/commerce/business-payment');
     if(settings.qr_image_url)window.open(imageUrl(settings.qr_image_url),'_blank','noopener');
     if(!confirm('Confirm that customer paid the 4YOO Business UPI account?'))return;
    }
   }
   const otp=prompt('Enter the customer delivery OTP:');
   if(!otp)return;
   const payload={status:'delivered',otp};if(mode)payload.payment_received_as=mode;
   await roleAction(`/delivery/orders/${id}/status`,'PATCH',payload);
   if(isCod)await loadDeliveryCashCommerce();
  }
  toast('Order updated');await loadRoleOrders();await loadRoleNotifications();
 }catch(e){toast(e.message)}
}

$('loginOpen').onclick=()=>state.token?logout():openDialog('loginDialog');
$('loginForm').addEventListener('submit',async e=>{
 e.preventDefault();if(state.authMode!=='login')return;
 const f=new FormData(e.currentTarget);setMessage('loginMessage','Signing in…');
 try{loginSuccess(await api('/auth/login',{method:'POST',body:JSON.stringify({email:String(f.get('email')).trim(),password:f.get('password')})}))}
 catch(err){setMessage('loginMessage',err.message)}
});
let msg91LoginReqId='';
let msg91RegistrationReqId='';
function msg91RequestId(data){
 if(!data)return '';
 if(typeof data==='string')return data;
 const nested=data.data;
 return String(data.reqId||data.req_id||data.request_id||nested?.reqId||nested?.req_id||nested?.request_id||((data.message&&String(data.message).toLowerCase()!=='success')?data.message:'')||'');
}
function msg91AccessToken(data){
 if(!data)return '';
 if(typeof data==='string'&&data.split('.').length===3)return data;
 const nested=data.data;
 const candidate=data['access-token']||data.access_token||data.token||nested?.['access-token']||nested?.access_token||nested?.token;
 if(candidate)return String(candidate);
 const message=data.message?String(data.message):'';
 return message.split('.').length===3?message:'';
}
function msg91Ready(){return typeof window.sendOtp==='function'&&typeof window.verifyOtp==='function'}
let msg91LoginRole='customer';
let msg91RegistrationRole='customer';
$('sendOtp').onclick=async()=>{
 const phone=$('otpPhone').value.trim();
 const requestedRole=selectedAuthRole();
 if(!/^\d{10}$/.test(phone)){setMessage('loginMessage','Enter a valid 10-digit mobile number.');return}
 try{await window.ensure4YooMSG91()}catch(error){setMessage('loginMessage',error.message||'Unable to load MSG91 OTP service.');return}
 if(!msg91Ready()){setMessage('loginMessage','MSG91 OTP service is not ready. Please retry.');return}
 setMessage('loginMessage','Sending OTP through MSG91 for '+authRoleLabel(requestedRole)+'…');$('sendOtp').disabled=true;
 try{
  msg91LoginReqId='';msg91LoginRole=requestedRole;
  window.sendOtp('91'+phone,(data)=>{
   if(selectedAuthRole()!==requestedRole)return;
   msg91LoginReqId=msg91RequestId(data);
   if(!msg91LoginReqId){setMessage('loginMessage','MSG91 sent response did not include a request ID. Please retry.');return}
   setMessage('loginMessage','OTP sent. Please check your phone.');$('otpCode').focus();
  },(error)=>{if(selectedAuthRole()===requestedRole)setMessage('loginMessage',error?.message||String(error||'MSG91 could not send OTP.'))});
 }catch(e){setMessage('loginMessage',e.message||'Unable to send OTP.')}
 finally{$('sendOtp').disabled=false}
};
$('verifyOtp').onclick=async()=>{
 const phone=$('otpPhone').value.trim(),otp=$('otpCode').value.trim();
 if(!/^\d{10}$/.test(phone)||!/^\d{6}$/.test(otp)){setMessage('loginMessage','Enter a valid phone number and 6-digit OTP.');return}
 if(!msg91LoginReqId){setMessage('loginMessage','Please request a fresh OTP first.');return}
 try{await window.ensure4YooMSG91()}catch(error){setMessage('loginMessage',error.message||'Unable to load MSG91 OTP service.');return}
 if(!msg91Ready()){setMessage('loginMessage','MSG91 OTP service is not ready. Please retry.');return}
 setMessage('loginMessage','Verifying OTP…');$('verifyOtp').disabled=true;
 window.verifyOtp(otp,async(data)=>{
  try{
   const accessToken=msg91AccessToken(data);
   if(!accessToken)throw Error('MSG91 verification did not return an access token.');
   setMessage('loginMessage','OTP verified. Signing in…');
   const requestedRole=msg91LoginRole||selectedAuthRole();
   const result=await api('/auth/msg91/login',{method:'POST',body:JSON.stringify({phone_number:phone,access_token:accessToken,requested_role:requestedRole})});
   if(result.registration_required){
    window.fouryooRegistrationTicket=result.access_token;
    window.fouryooRegistrationRole=requestedRole;
    $('regPhone').value=phone;
    renderRoleRegistrationFields();
    setAuthMode('register');
    $('regPhone').value=phone;
    setMessage('loginMessage','OTP verified. Complete the '+authRoleLabel(requestedRole)+' details to create this role.');
    return;
   }
   loginSuccess(result);
  }catch(e){setMessage('loginMessage',e.message||'Unable to sign in. Please try again.')}
  finally{$('verifyOtp').disabled=false}
 },(error)=>{
  setMessage('loginMessage',error?.message||String(error||'Incorrect or expired OTP.'));
  $('verifyOtp').disabled=false;
 },msg91LoginReqId);
};
$('sendRegOtp').onclick=async()=>{
 const phone=$('regPhone').value.trim();
 const requestedRole=selectedAuthRole();
 if(!/^\d{10}$/.test(phone)){setMessage('loginMessage','Enter a valid 10-digit mobile number.');return}
 try{await window.ensure4YooMSG91()}catch(error){setMessage('loginMessage',error.message||'Unable to load MSG91 OTP service.');return}
 if(!msg91Ready()){setMessage('loginMessage','MSG91 OTP service is not ready. Please retry.');return}
 msg91RegistrationReqId='';msg91RegistrationRole=requestedRole;
 setMessage('loginMessage','Sending registration OTP through MSG91…');
 $('sendRegOtp').disabled=true;
 try{
  window.sendOtp('91'+phone,(data)=>{
   if(selectedAuthRole()!==requestedRole)return;
   msg91RegistrationReqId=msg91RequestId(data);
   setMessage('loginMessage',msg91RegistrationReqId?'Registration OTP sent. Please check your phone.':'MSG91 response did not include a request ID. Please retry.');
   if(msg91RegistrationReqId)$('regOtp').focus();
   $('sendRegOtp').disabled=false;
  },(error)=>{
   if(selectedAuthRole()===requestedRole)setMessage('loginMessage',error?.message||String(error||'MSG91 could not send registration OTP.'));
   $('sendRegOtp').disabled=false;
  });
 }catch(e){setMessage('loginMessage',e.message||'Unable to send registration OTP.');$('sendRegOtp').disabled=false}
};
$('finishRegister').onclick=async()=>{
 const role=window.fouryooRegistrationRole||selectedAuthRole();
 const email=$('regEmail').value.trim(),phone=$('regPhone').value.trim(),password=$('regPassword').value,otp=$('regOtp').value.trim();
 const ownerName=$('regOwnerName')?.value.trim()||'';
 const shopName=$('regShopName')?.value.trim()||'';
 const fullName=$('regFullName')?.value.trim()||'';
 const customerName=$('regName')?.value.trim()||'';
 const name=role==='shop_owner'?ownerName:role==='delivery_partner'?fullName:customerName;
 if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^[0-9]{10}$/.test(phone)||password.length<8||name.length<2||(role==='shop_owner'&&shopName.length<2)){
  setMessage('loginMessage',role==='shop_owner'?'Enter owner name, shop name, valid email, 10-digit phone and password (at least 8 characters).':'Enter your name, valid email, 10-digit phone and password (at least 8 characters).');return;
 }
 if(!$('regTermsAccepted').checked){setMessage('loginMessage','Please read and accept the 4YOO Terms & Conditions to create your account.');return}
 if(!window.fouryooRegistrationTicket&&(!msg91RegistrationReqId||!/^[0-9]{6}$/.test(otp))){setMessage('loginMessage','Send and enter the 6-digit registration OTP first.');return}
 if(!window.fouryooRegistrationTicket){try{await window.ensure4YooMSG91()}catch(error){setMessage('loginMessage',error.message||'Unable to load MSG91 OTP service.');return}}
 if(!window.fouryooRegistrationTicket&&!msg91Ready()){setMessage('loginMessage','MSG91 OTP service is not ready. Please retry.');return}
 setMessage('loginMessage','Verifying registration OTP…');
 $('finishRegister').disabled=true;
 try{
  let ticket=window.fouryooRegistrationTicket||'';
  if(!ticket){
   const msg91Token=await new Promise((resolve,reject)=>{
    window.verifyOtp(otp,(data)=>{
     const token=msg91AccessToken(data);
     if(token)resolve(token);else reject(Error('MSG91 verification did not return an access token.'));
    },(error)=>reject(Error(error?.message||String(error||'Incorrect or expired OTP.'))),msg91RegistrationReqId);
   });
   const authResult=await api('/auth/msg91/login',{
    method:'POST',
    body:JSON.stringify({phone_number:phone,access_token:msg91Token,requested_role:role})
   });
   if(!authResult.registration_required){
    window.fouryooRegistrationTicket='';window.fouryooRegistrationRole='';msg91RegistrationReqId='';
    loginSuccess(authResult);return;
   }
   ticket=authResult.access_token||'';
   window.fouryooRegistrationRole=role;
   if(!ticket)throw Error('Server did not issue a registration ticket. Please retry.');
  }
  let endpoint,payload={phone_number:phone,access_token:ticket,password,email};
  if(role==='shop_owner'){
   endpoint='/auth/msg91/shop-owner/register';
   payload={...payload,owner_name:ownerName,shop_name:shopName,address:$('regAddress')?.value.trim()||null};
  }else if(role==='delivery_partner'){
   endpoint='/auth/msg91/delivery/register';
   payload={...payload,full_name:fullName};
  }else{
   endpoint='/auth/msg91/register';
   payload={...payload,name:customerName};
  }
  const result=await api(endpoint,{method:'POST',body:JSON.stringify(payload)});
  window.fouryooRegistrationTicket='';window.fouryooRegistrationRole='';msg91RegistrationReqId='';
  if(result.access_token)loginSuccess(result);
  else setMessage('loginMessage','Account created. Please sign in.');
 }catch(e){setMessage('loginMessage',e.message||'Unable to create account. Please try again.')}
 finally{$('finishRegister').disabled=false}
};
function logout(){stopRealtimeOrders();if(roleOrdersFallbackTimer){clearInterval(roleOrdersFallbackTimer);roleOrdersFallbackTimer=null;}updateProfileButton();document.querySelector('main').hidden=false;document.querySelector('.footer').hidden=false;$('rolePortal').hidden=true;state.token='';state.user=null;state.address=null;state.addresses=[];state.products=[];state.cart=[];state.wishlist=[];localStorage.removeItem('4yoo_token');updateProfileButton();$('loginOpen').textContent='Login';$('locationText').textContent='Choose your location';renderProducts();renderCart();setNotice('Sign in and choose your delivery location to discover products.');toast('You are signed out.')}
function setNotice(message){$('notice').textContent=message;$('notice').hidden=!message}
function updateLocation(){const a=state.address;$('locationText').textContent=a?(a.label||'Delivery')+' · '+(a.city||a.address||'Saved address'):'Choose your location';$('marketSubtitle').textContent=a?`Showing products available near ${a.city||a.label||'your address'}.`:'Set your delivery location to see available products.'}

async function loadNearbyShops(){
 const notice=$('nearbyShopsNotice'),grid=$('nearbyShopsGrid');
 if(!state.token||!state.address){
  state.shops=[];grid.innerHTML='';
  notice.textContent='Sign in and choose your verified delivery location to discover nearby shops.';
  return;
 }
 const a=state.address;
 const city=String(a.city||'').trim();
 const pin=String(a.pincode||'').trim();
 const lat=Number(a.latitude),lon=Number(a.longitude);
 if(!city||!/^\d{6}$/.test(pin)||!Number.isFinite(lat)||!Number.isFinite(lon)){
  state.shops=[];grid.innerHTML='';
  notice.textContent='Your saved address is missing verified city, pincode or GPS details. Please update your delivery address.';
  return;
 }
 notice.textContent='Finding approved shops within 10 km…';
 try{
  const q=new URLSearchParams({city,latitude:String(lat),longitude:String(lon),pincode:pin,radius_km:'10'});
  const result=await api('/shop-owner/nearby?'+q.toString());
  state.shops=Array.isArray(result.shops)?result.shops:[];
  $('nearbyShopsSubtitle').textContent=`${state.shops.length} approved shop(s) found near ${city}.`;
  if(!state.shops.length){
   grid.innerHTML='';
   notice.textContent='No approved shops are currently available within 10 km of this location. We will show shops when they become available.';
   return;
  }
  notice.textContent='';
  grid.innerHTML=state.shops.map(s=>{
   const name=esc(s.shop_name||'Local Shop');
   const address=esc([s.address,s.city].filter(Boolean).join(', '));
   const distance=Number(s.distance_km);
   const map=Number.isFinite(Number(s.latitude))&&Number.isFinite(Number(s.longitude))
    ?`<a class="btn btn-light" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${encodeURIComponent(s.latitude+','+s.longitude)}">View map</a>`:'';
   return `<article class="nearby-shop-card"><div class="nearby-shop-icon">🏪</div><div class="nearby-shop-info"><h3>${name}</h3><p>${address||'Address not available'}</p><span class="shop-distance">${Number.isFinite(distance)?distance.toFixed(2)+' km away':'Nearby shop'}</span><div class="nearby-shop-actions">${map}<a class="btn btn-primary" href="#products">Explore products</a></div></div></article>`;
  }).join('');
 }catch(e){
  state.shops=[];grid.innerHTML='';
  notice.textContent='Nearby shops could not be loaded: '+e.message;
 }
}
$('addressOpen').onclick=()=>{if(requireLogin())openAddressDialog()};
$('heroLocation').onclick=$('bottomLocation').onclick=()=>{if(requireLogin())openAddressDialog()};
$('heroShop').onclick=()=>$('products').scrollIntoView({behavior:'smooth'});
$('refreshNearbyShops').onclick=()=>loadNearbyShops();
$('refreshProducts').onclick=()=>state.token?loadProducts():openDialog('loginDialog');
async function openAddressDialog(){openDialog('addressDialog');setMessage('addressMessage','');await loadAddresses(true)}
async function loadAddresses(render=true){
 const rows=await api('/customer-addresses');state.addresses=Array.isArray(rows)?rows:[];
 state.address=state.addresses.find(a=>a.is_default)||state.addresses[0]||null;
 if(state.address&&!state.address.is_default){state.address=await api(`/customer-addresses/${state.address.id}/default`,{method:'PUT'});state.addresses=await api('/customer-addresses');}
 if(render)renderAddresses();
 updateLocation();
 void loadNearbyShops();
 if(state.cart.length)await loadCartPricing();
}
function renderAddresses(){
 const box=$('savedAddresses');
 if(!state.addresses.length){box.innerHTML='<p class="muted">No saved delivery addresses yet.</p>';return}
 box.innerHTML=state.addresses.map(a=>`<div class="saved-address ${state.address&&Number(state.address.id)===Number(a.id)?'active':''}"><input type="radio" name="savedAddress" value="${Number(a.id)}" ${state.address&&Number(state.address.id)===Number(a.id)?'checked':''}><label><b>${esc(a.label||'Delivery address')} ${a.is_default?'· Default':''}</b><small>${esc(a.address)}${a.city?' · '+esc(a.city):''}${a.pincode?' - '+esc(a.pincode):''}</small></label></div>`).join('');
 box.querySelectorAll('input[name=savedAddress]').forEach(input=>input.onchange=async()=>{try{const id=Number(input.value);state.address=await api(`/customer-addresses/${id}/default`,{method:'PUT'});await loadAddresses();await loadProducts();toast('Delivery address updated');$('addressDialog').close()}catch(e){toast(e.message)}});
}
async function fouryooReverseGeocode(lat,lon){
 const url='https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat='+encodeURIComponent(lat)+'&lon='+encodeURIComponent(lon);
 const response=await fetch(url,{headers:{'Accept':'application/json'}});
 if(!response.ok)throw Error('Could not retrieve address for this location.');
 const data=await response.json(),a=data.address||{};
 const city=a.city||a.town||a.village||a.municipality||a.city_district||'';
 const stateName=a.state||'';
 const pin=a.postcode||'';
 const street=[a.house_number,a.road||a.residential||a.pedestrian].filter(Boolean).join(' ');
 const area=a.suburb||a.neighbourhood||a.quarter||a.hamlet||'';
 if(!city||!stateName||!/^\d{6}$/.test(pin))throw Error('Address details or 6-digit pincode were not found. Please enter the full address manually.');
 return [street,area,city,stateName,pin].filter(Boolean).join(', ');
}
$('gpsButton').onclick=()=>{
 if(!navigator.geolocation){setMessage('addressMessage','GPS is not supported by this browser.');return}
 setMessage('addressMessage','Getting GPS and detecting your address…');
 navigator.geolocation.getCurrentPosition(async p=>{
  const f=$('addressForm').elements;
  f.latitude.value=p.coords.latitude;f.longitude.value=p.coords.longitude;
  try{f.address.value=await fouryooReverseGeocode(p.coords.latitude,p.coords.longitude);setMessage('addressMessage','Current location detected. Check the address and save it.')}
  catch(e){setMessage('addressMessage',e.message+' GPS coordinates are captured; edit the address before saving.')}
 },e=>setMessage('addressMessage','GPS error: '+e.message+'. You can enter your address manually.'),{enableHighAccuracy:true,timeout:20000,maximumAge:60000});
};
window.fouryooManualGeocode=async function(){
 const f=$('addressForm').elements,query=String(f.address.value||'').trim();
 if(query.length<5){setMessage('addressMessage','Enter your full address first.');return}
 setMessage('addressMessage','Finding coordinates for your address…');
 try{
  const url='https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&countrycodes=in&q='+encodeURIComponent(query);
  const response=await fetch(url,{headers:{'Accept':'application/json'}});
  if(!response.ok)throw Error('Address search is temporarily unavailable.');
  const rows=await response.json();
  if(!rows.length)throw Error('Address not found. Add area, city, state and pincode.');
  const item=rows[0],a=item.address||{};
  if(!/^\d{6}$/.test(a.postcode||''))throw Error('Please include a valid 6-digit pincode in the address.');
  f.latitude.value=Number(item.lat);f.longitude.value=Number(item.lon);
  setMessage('addressMessage','Location found. Verify the address and save it.');
 }catch(e){setMessage('addressMessage',e.message)}
};
$('addressForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!requireLogin())return;
 const f=new FormData(e.currentTarget),payload={label:String(f.get('label')).trim(),address:String(f.get('address')).trim(),latitude:Number(f.get('latitude')),longitude:Number(f.get('longitude')),is_default:true};
 if(!payload.label||!payload.address||!Number.isFinite(payload.latitude)||!Number.isFinite(payload.longitude)){setMessage('addressMessage','Complete all address fields and capture GPS.');return}
 setMessage('addressMessage','Verifying and saving address…');
 try{await api('/customer-addresses',{method:'POST',body:JSON.stringify(payload)});await loadAddresses();await loadProducts();$('addressDialog').close();toast('Delivery address saved');e.currentTarget.reset()}
 catch(err){setMessage('addressMessage',err.message)}
});
async function loadProducts(){
 if(!state.token){state.products=[];renderProducts();setNotice('Sign in and choose your delivery location to discover products.');return}
 setNotice('Loading nearby products…');
 try{const rows=await api('/products/marketplace');state.products=Array.isArray(rows)?rows:[];state.category='all';renderCategories();renderProducts();setNotice(state.products.length?'':'No products are currently available for your saved service location.')}
 catch(e){state.products=[];renderCategories();renderProducts();setNotice(e.message)}
}
function renderCategories(){
 const cats=[...new Set(state.products.map(p=>p.category).filter(Boolean))].sort();
 $('categories').innerHTML='<button class="category '+(state.category==='all'?'active':'')+'" data-cat="all">All products</button>'+cats.map(c=>`<button class="category ${state.category===c?'active':''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
 $('categories').querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{state.category=b.dataset.cat;renderCategories();renderProducts()});
}
function isWish(id){return state.wishlist.some(w=>Number(w.product_id)===Number(id)||Number(w.product?.id)===Number(id))}
function renderProducts(){
 const q=$('search').value.trim().toLowerCase();
 const sort=$('productSort')?.value||'recommended';
 let rows=state.products.filter(p=>(state.category==='all'||p.category===state.category)&&`${p.name||''} ${p.description||''} ${p.category||''}`.toLowerCase().includes(q));
 if(sort==='price-low') rows.sort((a,b)=>discountedPrice(a)-discountedPrice(b));
 else if(sort==='price-high') rows.sort((a,b)=>discountedPrice(b)-discountedPrice(a));
 else if(sort==='name') rows.sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
 else if(sort==='discount') rows.sort((a,b)=>Number(b.discount_percent||0)-Number(a.discount_percent||0));
 const count=$('productResultCount');
 if(count) count.textContent=state.products.length ? `${rows.length} product${rows.length===1?'':'s'} found` : 'Products available near your location will appear here';
 $('productsGrid').innerHTML=rows.map(p=>{
  const img=imageUrl(p.image_url),original=Number(p.selling_price||0),disc=Math.max(0,Math.min(100,Number(p.discount_percent||0))),price=discountedPrice(p),stock=Number(p.stock_quantity||0);
  const shopName=String(p.shop_name||'').trim(),shopId=Number(p.shop_id||0),shopCity=String(p.city||'').trim();
  const shopInfo=shopName?`<p class="product-shop">🏪 ${shopId?`<a href="/shop/${shopId}/">${esc(shopName)}</a>`:esc(shopName)}${shopCity?` · ${esc(shopCity)}`:''}</p>`:'';
  return `<article class="product-card"><div class="product-image" data-detail="${Number(p.id)}" role="button" tabindex="0" aria-label="View ${esc(p.name)}">${img?`<img src="${esc(img)}" alt="${esc(p.name)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.hidden=false">`:''}<span class="placeholder" ${img?'hidden':''}>🛍️</span>${disc?`<span class="discount-tag">${disc}% OFF</span>`:''}</div><div class="product-info"><h3>${esc(p.name)}</h3><p>${esc(p.category||p.description||'Local product')}</p>${shopInfo}${p.offer_active&&p.offer_title?`<p class="offer">${esc(p.offer_title)}</p>`:''}<div class="price-line"><span class="price">${money(price)}</span>${disc?`<span class="old-price">${money(original)}</span>`:''}</div><span class="stock ${stock<=0?'out-of-stock':''}">${stock>0?stock+' available':'Out of stock'}</span><div class="product-actions"><button class="btn btn-primary add-btn" data-add="${Number(p.id)}" ${stock<=0?'disabled':''}>Add to cart</button><button class="wish-btn ${isWish(p.id)?'active':''}" data-wish="${Number(p.id)}" aria-label="${isWish(p.id)?'Remove from':'Add to'} wishlist">${isWish(p.id)?'♥':'♡'}</button></div></div></article>`;
 }).join('');
 if(!rows.length){
  const message=state.products.length?'No products match your search or selected category. Try changing the filters.':'Products will appear here when shops list items for your delivery area.';
  $('productsGrid').innerHTML=`<div class="product-empty"><span>🛍️</span><h3>No products to show</h3><p>${esc(message)}</p></div>`;
 }
 $('productsGrid').querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>addToCart(Number(b.dataset.add)));
 $('productsGrid').querySelectorAll('[data-wish]').forEach(b=>b.onclick=()=>toggleWish(Number(b.dataset.wish)));
 $('productsGrid').querySelectorAll('[data-detail]').forEach(b=>{
  b.onclick=()=>showProduct(Number(b.dataset.detail));
  b.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showProduct(Number(b.dataset.detail));}};
 });
}
$('productSort')?.addEventListener('change',renderProducts);
let searchRenderTimer;
$('search').addEventListener('input',()=>{clearTimeout(searchRenderTimer);searchRenderTimer=setTimeout(renderProducts,120)});
let cartPricing=null,cartPricingError=null;
async function loadCartPricing(){
 cartPricing=null;cartPricingError=null;
 if(!state.token||!state.cart.length||!state.address){renderCart();return}
 const lat=Number(state.address.latitude),lon=Number(state.address.longitude);
 if(!state.address.id||!Number.isFinite(lat)||!Number.isFinite(lon)){
  cartPricingError='Please select a verified delivery address with GPS coordinates.';
  renderCart();return;
 }
 try{
  const q=new URLSearchParams({latitude:String(lat),longitude:String(lon),address_id:String(state.address.id),redeem_hearts:String(Boolean(redeemHearts && heartWalletBalance>=10))});
  cartPricing=await api('/cart/pricing-preview?'+q.toString());
 }catch(e){cartPricingError=e.message}
 renderCart();
}
async function loadCart(){
 if(!state.token){state.cart=[];cartPricing=null;cartPricingError=null;heartWalletBalance=0;redeemHearts=false;renderCart();return}
 try{const wallet=await api('/customer/hearts');heartWalletBalance=Number(wallet.available_balance??wallet.balance??0);if(heartWalletBalance<10)redeemHearts=false;}catch(_){heartWalletBalance=0;redeemHearts=false;}
 try{
  const rows=await api('/cart');
  state.cart=Array.isArray(rows)?rows:[];
  await loadCartPricing();
  renderCart();
 }catch(e){toast('Cart: '+e.message)}
}
async function addToCart(id){if(!requireLogin())return;try{await api('/cart',{method:'POST',body:JSON.stringify({product_id:id,quantity:1})});await loadCart();toast('Added to cart')}catch(e){toast(e.message)}}
function renderCart(){
 const count=state.cart.reduce((n,i)=>n+Number(i.quantity||0),0);$('cartCount').textContent=count;
 const cartGroups=new Map();
 state.cart.forEach(item=>{
  const key=String(item.shop_owner_id||'shop');
  if(!cartGroups.has(key))cartGroups.set(key,[]);
  cartGroups.get(key).push(item);
 });
 $('cartItems').innerHTML=state.cart.length?[...cartGroups.entries()].map(([shopId,items])=>`<section class="cart-shop-group"><div class="cart-shop-heading"><span>SHOP ORDER</span><small>${items.length} item${items.length===1?'':'s'}</small></div>${items.map(i=>`<div class="cart-row"><div><b>${esc(i.product_name||'Product')}</b><span>${money(i.selling_price)} × ${Number(i.quantity)}</span></div><div class="qty-controls"><button data-dec="${Number(i.id)}" aria-label="Decrease">−</button><b>${Number(i.quantity)}</b><button data-inc="${Number(i.id)}" aria-label="Increase">+</button><button data-rem="${Number(i.id)}" aria-label="Remove">×</button></div></div>`).join('')}</section>`).join(''):'<p class="muted">Your cart is empty. Add a nearby product to get started.</p>';
 const shopCount=cartGroups.size;
 const deliveryLabel=$('deliveryPricingNote');
 if(deliveryLabel&&cartPricing)deliveryLabel.textContent=`Distance-based delivery calculated separately for ${shopCount} shop${shopCount===1?'':'s'}. ₹9 platform fee charged once per checkout.`;
 $('cartTotal').textContent=money(cartPricing?.subtotal??state.cart.reduce((n,i)=>n+Number(i.subtotal||Number(i.selling_price||0)*Number(i.quantity||0)),0));
 $('deliveryFeeTotal').textContent=cartPricing?money(cartPricing.delivery_fee):'Unavailable';
 $('platformFeeTotal').textContent=cartPricing?money(cartPricing.platform_fee):'—';
 const redeemRow=$('heartRedeemRow'),redeemInput=$('redeemHearts');
 if(redeemRow){redeemRow.hidden=heartWalletBalance<10;}
 if(redeemInput){redeemInput.checked=Boolean(redeemHearts && heartWalletBalance>=10);}
 if($('heartRedeemBalance'))$('heartRedeemBalance').textContent=`${heartWalletBalance} ❤️`;
 $('checkoutGrandTotal').textContent=cartPricing?money(cartPricing.total_amount):'Unavailable';
 $('deliveryPricingNote').textContent=cartPricing?`Distance-based delivery calculated separately for ${shopCount} shop${shopCount===1?'':'s'}. ₹9 platform fee charged once per checkout.`:(cartPricingError||'Select a verified delivery address to calculate delivery charges.');
 $('cashCheckout').disabled=!cartPricing;
 $('onlineCheckout').disabled=!cartPricing;
 $('cartItems').querySelectorAll('[data-dec],[data-inc],[data-rem]').forEach(b=>b.onclick=async()=>{
  const id=Number(b.dataset.dec||b.dataset.inc||b.dataset.rem),item=state.cart.find(i=>Number(i.id)===id);if(!item)return;
  try{if(b.dataset.rem||Number(item.quantity)+(b.dataset.inc?1:-1)<1)await api('/cart/'+id,{method:'DELETE'});else await api('/cart/'+id,{method:'PUT',body:JSON.stringify({quantity:Number(item.quantity)+(b.dataset.inc?1:-1)})});await loadCart()}catch(e){setMessage('cartMessage',e.message)}
 });
}
$('cartOpen').onclick=async()=>{if(!requireLogin())return;setMessage('cartMessage','');await loadCart();openDialog('cartDialog')};
$('redeemHearts')?.addEventListener('change',async e=>{redeemHearts=Boolean(e.target.checked);await loadCartPricing()});
async function cashCheckout(){
 if(!requireLogin())return;if(!state.address){setMessage('cartMessage','Please save/select a delivery address first.');return}if(!state.cart.length){setMessage('cartMessage','Your cart is empty.');return}
 setMessage('cartMessage','Checking distance and delivery charges…');
 try{
  await loadCartPricing();
  if(!cartPricing)throw Error(cartPricingError||'Delivery pricing is unavailable.');
  setMessage('cartMessage','Placing your order…');
  const q=new URLSearchParams({payment_method:'cash',address_id:String(state.address.id),redeem_hearts:String(Boolean(redeemHearts && heartWalletBalance>=10))});const order=await api('/cart/checkout?'+q,{method:'POST'});await loadCart();await loadProducts();setMessage('cartMessage','');$('cartDialog').close();toast('Order placed successfully');await showOrders(order.id)}
 catch(e){setMessage('cartMessage',e.message)}
}
$('cashCheckout').onclick=cashCheckout;
async function loadRazorpay(){if(window.Razorpay)return;await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://checkout.razorpay.com/v1/checkout.js';s.onload=resolve;s.onerror=()=>reject(Error('Unable to load secure payment checkout.'));document.head.appendChild(s)})}
$('onlineCheckout').onclick=async()=>{
 if(!requireLogin())return;if(!state.address){setMessage('cartMessage','Please save/select a delivery address first.');return}if(!state.cart.length){setMessage('cartMessage','Your cart is empty.');return}
 setMessage('cartMessage','Checking distance and delivery charges…');
 try{
  await loadCartPricing();
  if(!cartPricing)throw Error(cartPricingError||'Delivery pricing is unavailable.');
  setMessage('cartMessage','Preparing secure Razorpay checkout…');
  await loadRazorpay();
  const q=new URLSearchParams({address_id:String(state.address.id),redeem_hearts:String(Boolean(redeemHearts && heartWalletBalance>=10))});
  const order=await api('/payment/create-order?'+q,{method:'POST',body:JSON.stringify({})});
  if(!order.order_id||!order.key_id||!order.amount)throw Error('Payment order response is incomplete.');
  $('cartDialog').close();
  // Backend returns amount in paise (amount_paise); do not multiply by 100 again.
  const checkout=new Razorpay({key:order.key_id,amount:Number(order.amount),currency:order.currency||'INR',name:'4YOO',description:'4YOO customer order',order_id:order.order_id,prefill:{email:state.user?.email||''},handler:async response=>{
   try{await api('/payment/verify',{method:'POST',body:JSON.stringify({razorpay_payment_id:response.razorpay_payment_id,razorpay_order_id:response.razorpay_order_id,razorpay_signature:response.razorpay_signature})});await loadCart();await loadProducts();toast('Payment verified and order placed');await showOrders()}
   catch(e){alert('Payment verification was not confirmed: '+e.message+'. Please check My Orders before attempting another payment.')}
  },modal:{ondismiss:()=>toast('Payment window closed; any unused Heart reservation expires automatically.')}});
  checkout.on('payment.failed',r=>{api('/payment/cancel-order',{method:'POST',body:JSON.stringify({razorpay_order_id:order.order_id})}).catch(()=>{});alert('Payment failed: '+(r.error?.description||'Please try again'))});
  checkout.open();
 }catch(e){openDialog('cartDialog');setMessage('cartMessage',e.message)}
};
async function toggleWish(id){
 if(!requireLogin())return;
 try{if(isWish(id))await api('/wishlist/'+id,{method:'DELETE'});else await api('/wishlist/'+id,{method:'POST'});state.wishlist=await api('/wishlist');renderProducts();toast(isWish(id)?'Wishlist updated':'Saved to wishlist')}
 catch(e){toast(e.message)}
}
async function showProduct(id){
 try{
  let p;
  try {
   p = await api('/seo/products/'+id);
  } catch (error) {
   p = await api('/products/'+id);
  }

  const category = String(p.category || 'General');
  const related = state.products.filter(item =>
   String(item.category || 'General').toLowerCase() === category.toLowerCase()
  );

  let shopData = null;
  if (p.shop_id) {
   try {
    shopData = await api('/seo/shops/'+p.shop_id);
   } catch (error) {
    console.warn('Public shop profile unavailable:', error);
   }
  }

  const shop = shopData?.shop || {};
  const rating = shopData?.rating || {};
  const shopImage = imageUrl(shop.profile_photo_url);
  const img = imageUrl(p.image_url);
  const stock = Number(p.stock_quantity || 0);

  $('productDetail').innerHTML = `
   <nav style="font-size:13px;color:#777;margin-bottom:16px">
    <a href="/" style="color:#25804b">Home</a> ›
    <button type="button" id="productCategoryLink"
     style="border:0;background:none;color:#25804b;cursor:pointer;font:inherit">
     ${esc(category)}
    </button> › ${esc(p.name)}
   </nav>

   <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;align-items:start">
    <div style="background:#f8faf7;border-radius:16px;padding:16px;text-align:center">
     ${img ? `<img src="${esc(img)}" alt="${esc(p.name)}"
      style="width:100%;height:300px;object-fit:contain">` : ''}
    </div>
    <div>
     <h2 style="margin-top:0">${esc(p.name)}</h2>
     <p style="color:#777">${esc(category)}</p>
     <p>${esc(p.description || 'No description available.')}</p>
     <h2 style="color:#25804b">${money(discountedPrice(p))}</h2>${Number(p.discount_percent)>0?`<p><del>${money(p.selling_price)}</del></p>`:""}
     ${Number(p.discount_percent)>0 ? `<p style="color:#e66a21">${Number(p.discount_percent)}% OFF</p>` : ''}
     <p style="color:${stock>0?'#25804b':'#c33'}">
      ${stock>0 ? stock+' available' : 'Currently out of stock'}
     </p>
     <button class="btn btn-primary full" id="detailAdd"
      ${stock<=0?'disabled':''}>Add to cart</button>
    </div>
   </div>

   ${p.shop_id ? `
   <section style="margin-top:25px;padding:18px;border:1px solid #e5e9e5;border-radius:16px;background:#fff">
    <div style="font-size:12px;color:#e66a21;font-weight:800;letter-spacing:1px;margin-bottom:12px">
     SOLD BY
    </div>
    <div style="display:flex;align-items:center;gap:15px;flex-wrap:wrap">
     ${shopImage
       ? `<img src="${esc(shopImage)}" alt="${esc(shop.shop_name||p.shop_name||'Shop')}"
          style="width:88px;height:88px;object-fit:cover;border-radius:14px;border:1px solid #eee">`
       : `<div style="width:88px;height:88px;border-radius:14px;background:#f1f7f1;display:grid;place-items:center;font-size:34px">🏪</div>`}
     <div style="flex:1;min-width:160px">
      <h3 style="margin:0 0 7px">${esc(shop.shop_name || p.shop_name || 'Local Shop')}</h3>
      <p style="margin:4px 0;color:#777;font-size:13px">${esc(shop.owner_name || '')}</p>
      <p style="margin:4px 0;color:#777;font-size:13px">
       ${esc([shop.address,shop.city,shop.pincode].filter(Boolean).join(', ') || p.city || 'Local shop')}
      </p>
      <p style="margin:5px 0;color:#d18b18;font-size:13px">
       ${Number(rating.average_rating || 0).toFixed(1)} ★
       (${Number(rating.total_ratings || 0)} ratings)
      </p>
     </div>
    </div>
    <button type="button" class="btn btn-outline full" id="visitProductShop"
     style="margin-top:15px">Visit Shop →</button>
   </section>` : ''}

   <section class="product-reviews-section">
    <div class="product-reviews-heading"><h3>Customer Reviews</h3><span id="productReviewSummary" class="muted">Loading ratings…</span></div>
    <div id="productReviewsList"><p class="muted">Loading reviews…</p></div>
    <div id="productReviewFormWrap"></div>
   </section>
   <section style="margin-top:30px">
    <h3>Related Products in ${esc(category)}</h3>
    <div class="flipkart-related-grid">
     ${related.length ? related.map(item => {
      const itemImg = imageUrl(item.image_url);
      return `<article class="flipkart-related-card"
       data-related-product="${Number(item.id)}">
       ${itemImg ? `<img src="${esc(itemImg)}" alt="${esc(item.name)}">` : ''}
       <b>${esc(item.name)}</b>
       <p>${money(discountedPrice(item))}</p>
       <span style="font-size:12px;color:#25804b">View product →</span>
      </article>`;
     }).join('') : '<p class="muted">No other products in this category yet.</p>'}
    </div>
   </section>`;

  loadProductReviews(Number(p.id));

  $('productCategoryLink').onclick = () => {
   state.category = category;
   renderCategories();
   renderProducts();
   $('productDialog').close();
   $('productsGrid').scrollIntoView({behavior:'smooth'});
  };

  $('productDetail').querySelectorAll('[data-related-product]').forEach(card => {
   card.onclick = () => showProduct(Number(card.dataset.relatedProduct));
  });

  const visitShop = $('visitProductShop');
  if (visitShop && p.shop_id) {
   visitShop.onclick = () => {
    window.location.href = '/shop/' + Number(p.shop_id) + '/';
   };
  }

  $('detailAdd').onclick = async () => {
   await addToCart(id);
   $('productDialog').close();
  };

  openDialog('productDialog');
 }catch(e){toast(e.message)}
}
function orderProgressMarkup(order){
 const delivery=String(order.delivery_status||'').toLowerCase();
 const shop=String(order.shop_order_status||'').toLowerCase();
 const cancelled=[delivery,shop,String(order.status||'').toLowerCase()].some(s=>s.includes('cancel'));
 if(cancelled)return '<div class="order-progress cancelled"><span>Order cancelled</span></div>';
 const steps=[
  {key:'placed',label:'Placed'},
  {key:'accepted',label:'Accepted'},
  {key:'preparing',label:'Preparing'},
  {key:'ready',label:'Ready'},
  {key:'picked',label:'Picked up'},
  {key:'delivered',label:'Delivered'}
 ];
 let active=0;
 if(['accepted','preparing','ready_for_pickup'].includes(shop))active=Math.max(active,1);
 if(shop==='preparing')active=Math.max(active,2);
 if(shop==='ready_for_pickup'||['assigned','picked_up','out_for_delivery','delivered'].includes(delivery))active=Math.max(active,3);
 if(['picked_up','out_for_delivery','delivered'].includes(delivery))active=Math.max(active,4);
 if(delivery==='delivered')active=5;
 return `<ol class="order-progress" aria-label="Order progress">${steps.map((s,i)=>`<li class="${i<=active?'done':''} ${i===active?'current':''}"><span>${i<active?'✓':i+1}</span><small>${s.label}</small></li>`).join('')}</ol>`;
}


let orderTrackingTimer = null;
let orderTrackingBusy = false;

async function refreshOrderTracking(ids){
 if(orderTrackingBusy)return;
 orderTrackingBusy=true;
 try{
  const states=await Promise.all(ids.map(async id=>{
   const box=$('ordersList').querySelector(`[data-order-tracking="${id}"]`);
   if(!box)return true;
   try{
    const d=await api(`/delivery/orders/${id}/status`);
    const status=String(d.delivery_status||'pending').toLowerCase();
    const partner=d.delivery_partner;
    const lat=Number(partner?.latitude),lng=Number(partner?.longitude);
    const time=partner?.last_location_update?Date.parse(partner.last_location_update):NaN;
    const fresh=Number.isFinite(time)&&Date.now()-time>=0&&Date.now()-time<=180000;
    const gps=partner&&Number.isFinite(lat)&&Number.isFinite(lng)
      &&Math.abs(lat)<=90&&Math.abs(lng)<=180&&fresh;
    const terminal=['delivered','cancelled'].includes(status);
    let html=`<b>Delivery tracking</b><p>${esc(status.replaceAll('_',' '))}</p>`;
    if(partner?.name)html+=`<p>Delivery partner: ${esc(partner.name)}</p>`;
    if(gps){
     html+=`<a class="tracking-map-link" href="https://www.google.com/maps/search/?api=1&query=${lat},${lng}" target="_blank" rel="noopener noreferrer">View location on map ↗</a>`;
    }else if(terminal){
     html+='<p class="tracking-muted">Tracking completed.</p>';
    }else{
     html+='<p class="tracking-muted">GPS location is not available yet.</p>';
    }
    box.innerHTML=html;
    return terminal;
   }catch(e){
    box.textContent='Unable to refresh tracking.';
    return false;
   }
  }));
  if(states.length&&states.every(Boolean)&&orderTrackingTimer){
   clearInterval(orderTrackingTimer);
   orderTrackingTimer=null;
  }
 }finally{
  orderTrackingBusy=false;
 }
}

async function showOrders(highlightId){
 if(!requireLogin())return;
 try{
  const rows=await api('/sales');
  $('ordersList').innerHTML=Array.isArray(rows)&&rows.length?rows.map(o=>{
   const id=Number(o.id),delivered=String(o.delivery_status||'').toLowerCase()==='delivered';
   const receipt=delivered&&!o.receipt_confirmed
    ?`<button class="btn btn-primary" data-confirm-receipt="${id}">Confirm Receipt</button>`:'';
   const rate=delivered
    ?`<button class="btn btn-light" data-rate-order="${id}">Rate Shop</button>`:'';
    const reorder=Array.isArray(o.items)&&o.items.some(i=>Number(i.product_id)>0&&Number(i.quantity)>0)
     ?`<button class="btn btn-light" data-reorder-order="${id}">Reorder</button>`:'';
   const cancelStatus=String(o.delivery_status||'pending').toLowerCase();
   const cancellable=!['picked_up','out_for_delivery','delivered','cancelled'].includes(cancelStatus);
   const cancelButton=cancellable?`<button class="btn btn-light" data-cancel-order="${id}">Cancel Order</button>`:'';
   return `<article class="order-card"><b>Order ${esc(o.invoice_number||('#'+id))}</b>
    <p>Status: <b>${esc(String(o.delivery_status||o.shop_order_status||o.status||'pending').replaceAll('_',' '))}</b></p>
    ${orderProgressMarkup(o)}
    <div class="order-tracking" data-order-tracking="${id}">Loading tracking...</div>
    <p>Total: ${money(o.total_amount)}</p>
    ${o.receipt_confirmed?'<p>Receipt confirmed ✓</p>':''}
    ${Number(o.id)===Number(highlightId)?'<b class="stock">Just placed</b>':''}
    <div class="order-buttons"><button class="btn btn-light" data-view-order="${id}">View Details</button>${cancelButton}${receipt}${rate}${reorder}</div></article>`;
  }).join(''):'<p class="muted">No orders yet.</p>';
  $('ordersList').querySelectorAll('[data-cancel-order]').forEach(b=>b.onclick=async()=>{
   const orderId=Number(b.dataset.cancelOrder);
   if(!Number.isInteger(orderId)||orderId<=0)return;
   if(!confirm('Cancel this order? If you paid online, a refund will be initiated when eligible.'))return;
   b.disabled=true;
   try{
    const result=await api(`/payment/refund/${orderId}`,{method:'POST'});
    toast(result.message||'Order cancelled successfully');
    await showOrders();
   }catch(e){toast(e.message||'Unable to cancel this order');b.disabled=false}
  });
  $('ordersList').querySelectorAll('[data-view-order]').forEach(b=>b.onclick=()=>{
    const order=rows.find(o=>Number(o.id)===Number(b.dataset.viewOrder));
    if(!order)return;
    const items=Array.isArray(order.items)?order.items:[];
    const itemRows=items.length?items.map(item=>{
     const product=item.product||{};
     const name=product.name||item.product_name||('Product #'+(item.product_id||''));
     const qty=Number(item.quantity||1);
     const unit=Number(item.unit_price??item.price??product.selling_price??product.price??0);
     const line=Number(item.total_price??item.subtotal??(unit*qty));
     return `<div class="order-detail-item"><span>${esc(name)} × ${qty}</span><b>${money(line)}</b></div>`;
    }).join(''):'<p class="muted">Item details are not available.</p>';
    const address=order.delivery_address||order.shipping_address||order.address||{};
    const addressText=typeof address==='string'?address:[
     address.name,address.address_line||address.address_line1,address.address_line2,
     address.area,address.city,address.state,address.pincode||address.postal_code
    ].filter(Boolean).join(', ');
    const status=String(order.delivery_status||order.shop_order_status||order.status||'pending').replaceAll('_',' ');
    $('orderDetailContent').innerHTML=`
     <p><b>Order:</b> ${esc(order.invoice_number||('#'+order.id))}</p>
     <p><b>Status:</b> <span class="order-detail-status">${esc(status)}</span></p>
     ${orderProgressMarkup(order)}
     <h3>Items</h3>${itemRows}
     <div class="order-detail-total"><span>Order total</span><b>${money(order.total_amount)}</b></div>
     <h3>Payment</h3><p><b>Method:</b> ${esc(order.payment_method||order.payment_type||'Not available')}</p>
     <p><b>Payment status:</b> ${esc(order.payment_status||order.payment_state||'Not available')}</p>
     ${order.shop_name?`<h3>Shop</h3><p>${esc(order.shop_name)}</p>`:''}
     ${addressText?`<h3>Delivery address</h3><p>${esc(addressText)}</p>`:''}`;
    openDialog('orderDetailDialog');
    api(`/payment/refund/${Number(order.id)}/status`).then(refund=>{
     if(!refund||refund.refund_status==='not_requested')return;
     const rawStatus=String(refund.refund_status||'pending').toLowerCase();
     const label=rawStatus==='not_required'?'No refund required':`Refund ${rawStatus.replaceAll('_',' ')}`;
     const statusClass=['processed','failed','pending'].includes(rawStatus)?rawStatus:'neutral';
     const reference=refund.razorpay_refund_id
      ?`<p><b>Refund reference:</b> <code>${esc(refund.razorpay_refund_id)}</code></p>`:'';
     const processed=refund.processed_at
      ?`<p><b>Updated:</b> ${esc(new Date(refund.processed_at).toLocaleString())}</p>`:'';
     $('orderDetailContent').insertAdjacentHTML('beforeend',`
      <section class="order-refund-panel">
       <h3>Refund status</h3>
       <p><span class="refund-status-badge ${statusClass}">${esc(label)}</span></p>
       ${refund.refund_amount!=null?`<p><b>Refund amount:</b> ${money(refund.refund_amount)}</p>`:''}
       ${reference}${processed}
       <p class="muted refund-sync-note">Status is updated automatically when Razorpay confirms the refund.</p>
      </section>`);
    }).catch(()=>{});
   });
   $('ordersList').querySelectorAll('[data-reorder-order]').forEach(b=>b.onclick=async()=>{
    const order=rows.find(o=>Number(o.id)===Number(b.dataset.reorderOrder));
    const items=Array.isArray(order?.items)?order.items:[];
    if(!items.length){toast('No products available in this order');return}
    b.disabled=true;
    let added=0;
    const failed=[];
    try{
     for(const item of items){
      const productId=Number(item.product_id),quantity=Number(item.quantity);
      if(!Number.isInteger(productId)||productId<=0||!Number.isInteger(quantity)||quantity<=0){
       failed.push('Invalid order item');continue;
      }
      try{
       await api('/cart',{method:'POST',body:JSON.stringify({product_id:productId,quantity})});
       added++;
      }catch(e){
       failed.push((item.product?.name||('Product #'+productId))+': '+e.message);
      }
     }
     if(added>0){
      await loadCart();
      $('ordersDialog').close();
      openDialog('cartDialog');
     }
     if(failed.length){
      toast(`Added ${added}; ${failed.length} item(s) could not be added. See console for details.`);
      console.warn('4YOO reorder skipped items:',failed);
     }else{
      toast(`Successfully added ${added} product(s) to cart`);
     }
    }catch(e){toast('Reorder failed: '+e.message)}
    finally{b.disabled=false}
   });
   $('ordersList').querySelectorAll('[data-confirm-receipt]').forEach(b=>b.onclick=async()=>{
   b.disabled=true;
   try{
    await api(`/customer/orders/${b.dataset.confirmReceipt}/confirm-receipt`,{method:'POST'});
    toast('Receipt confirmed successfully');
    await showOrders();
   }catch(e){toast(e.message);b.disabled=false}
  });
  $('ordersList').querySelectorAll('[data-rate-order]').forEach(b=>b.onclick=async()=>{
   const rating=Number(prompt('Rate this shop from 1 to 5:'));
   if(!Number.isInteger(rating)||rating<1||rating>5){toast('Please enter a rating from 1 to 5');return}
   const review=prompt('Write an optional review:')||'';
   b.disabled=true;
   try{
    await api('/shop-ratings',{method:'POST',body:JSON.stringify({sale_id:Number(b.dataset.rateOrder),rating,review})});
    toast('Thank you for your review');
    b.remove();
   }catch(e){toast(e.message);b.disabled=false}
  });
  openDialog('ordersDialog');
  const trackingIds = [...$('ordersList').querySelectorAll('[data-order-tracking]')]
   .map(el => Number(el.dataset.orderTracking));
  watchRealtimeOrders(trackingIds,()=>{
   if($('ordersDialog')?.open)showOrders();
  });
  if (orderTrackingTimer) clearInterval(orderTrackingTimer);
  if (trackingIds.length) {
   refreshOrderTracking(trackingIds);
   orderTrackingTimer = setInterval(() => {
    if (!$('ordersDialog').open) {
     clearInterval(orderTrackingTimer);
     orderTrackingTimer = null;
    } else {
     showOrders();
    }
   }, 20000);
  }
 }catch(e){toast(e.message)}
}
function addAccountButton(){
 if(document.querySelector('[data-orders-button]'))return;
 const b=document.createElement('button');b.className='text-btn';b.textContent='My orders';b.dataset.ordersButton='1';b.onclick=()=>showOrders();$('loginOpen').before(b);
}
async function loadCustomerAds(){
 const section=$('customerAds'),grid=$('customerAdsGrid');if(!section||!grid)return;
 try{
  const rows=await api('/ads/customer');
  const ads=Array.isArray(rows)?rows:[];
  const active=ads.filter(a=>a.is_active===true&&a.status==='approved'&&(!a.end_date||new Date(a.end_date).getTime()>=Date.now()));
  grid.innerHTML=active.map(a=>`<a class="role-order" href="${esc(a.target_url||'#products')}" ${a.target_url?'target="_blank" rel="noopener"':''} style="display:block;text-decoration:none;color:inherit;overflow:hidden"><img src="${esc(imageUrl(a.image_url))}" alt="${esc(a.title)}" loading="lazy" style="width:100%;height:150px;object-fit:cover;border-radius:12px"><h3>${esc(a.title)}</h3><p>${esc(a.description||'Featured local shop')}</p></a>`).join('');
  section.hidden=active.length===0;
 }catch(_){section.hidden=true;grid.innerHTML='';}
}
async function initCustomer(){
 try{
  // Load independent customer data together; address/cart pricing remains coordinated
  // by loadAddresses() and loadCart(), avoiding serial startup waits and duplicate pricing.
  const results=await Promise.allSettled([
   loadAddresses(),
   loadCart(),
   api('/wishlist').catch(()=>[]),
   loadCustomerAds()
  ]);
  const addressResult=results[0];
  if(addressResult.status==='rejected')throw addressResult.reason;
  const wishlistRows=results[2].status==='fulfilled'?results[2].value:[];
  state.wishlist=Array.isArray(wishlistRows)?wishlistRows:[];
  if(state.address)await loadProducts();
  else{setNotice('Add a verified delivery address to see shops and products near you.');openDialog('addressDialog');renderAddresses()}
  renderProducts();
  addAccountButton();
 }catch(e){setNotice(e.message)}
}
async function init(){
 setAuthMode('login');
 updateProfileButton();
 if(state.token){
  $('loginOpen').textContent='Logout';
  try{
   const me=await api('/auth/me');
   state.user=me.user||me;
   await initActiveRole();
  }catch(e){
   state.user={role:'customer',roles:['customer']};
   await initCustomer();
  }
 }else{updateProfileButton();setNotice('Sign in and choose your delivery location to discover products.');renderCart()}
}

/* SEO_PUBLIC_PAGES: public product/shop/category landing pages */
(async function render4YooSeoPage(){
  const path = decodeURIComponent(location.pathname);
  const match = path.match(/^\/(product|shop|category)\/([^/]+)\/?$/i);
  if (!match) return;

  const kind = match[1].toLowerCase();
  const value = match[2];
  const apiRoot = 'https://fouryoo.onrender.com/api/seo';
  const siteRoot = 'https://fouryoo-customer-website.onrender.com';
  const escSeo = v => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
  const moneySeo = n => '₹' + Number(n || 0).toFixed(2);
  const imageSeo = v => !v ? '' : (/^https?:\/\//i.test(v) ? v : 'https://fouryoo.onrender.com' + (String(v).startsWith('/') ? '' : '/') + v);

  document.querySelectorAll('main, #rolePortal').forEach(el => el.hidden = true);
  const page = document.createElement('main');
  page.id = 'seoLandingPage';
  page.style.cssText = 'max-width:1100px;margin:35px auto;padding:20px;font-family:Arial,sans-serif;color:#222;min-height:65vh';
  document.body.insertBefore(page, document.body.firstChild);

  function setSeo(title, description, canonical, image, type='website', jsonld=null) {
    document.title = title;
    const setMeta = (selector, attr, value) => {
      let el = document.head.querySelector(selector);
      if (!el) { el = document.createElement('meta'); document.head.appendChild(el); }
      el.setAttribute(attr, value);
    };
    setMeta('meta[name="description"]','content',description);
    setMeta('meta[property="og:title"]','content',title);
    setMeta('meta[property="og:description"]','content',description);
    setMeta('meta[property="og:url"]','content',canonical);
    setMeta('meta[property="og:type"]','content',type);
    if (image) setMeta('meta[property="og:image"]','content',image);
    let link = document.querySelector('link[rel="canonical"]');
    if (!link) { link=document.createElement('link'); link.rel='canonical'; document.head.appendChild(link); }
    link.href=canonical;
    if (jsonld) {
      const old=document.getElementById('seo-jsonld');
      if(old) old.remove();
      const script=document.createElement('script');
      script.id='seo-jsonld'; script.type='application/ld+json';
      script.textContent=JSON.stringify(jsonld);
      document.head.appendChild(script);
    }
  }

  function productCard(p) {
    const img=imageSeo(p.image_url);
    return `<article style="border:1px solid #eee;border-radius:12px;padding:14px;margin:10px 0;display:flex;gap:15px;align-items:center">
      ${img?`<img src="${escSeo(img)}" alt="${escSeo(p.name)}" style="width:110px;height:110px;object-fit:contain">`:''}
      <div><h2 style="margin:0 0 8px">${escSeo(p.name)}</h2>
      <p>${escSeo(p.category||'Local product')}</p>
      <strong>${moneySeo(discountedPrice(p))}</strong>${Number(p.discount_percent)>0?` <del>${moneySeo(p.selling_price)}</del>`:""}
      ${Number(p.discount_percent)>0?`<span> (${Number(p.discount_percent)}% off)</span>`:''}
      <p><a href="/product/${Number(p.id)}/">View product</a></p></div></article>`;
  }

  try {
    if (kind === 'product') {
      if (!/^\d+$/.test(value)) throw new Error('Invalid product URL');
      const response=await fetch(`${apiRoot}/products/${value}`);
      if(!response.ok) throw new Error('Product not found');
      const p=await response.json();
      const title=`${p.name} | Buy Online on 4YOO`;
      const desc=(p.description||`${p.name} available from a nearby approved shop on 4YOO.`).slice(0,155);
      const canonical=`${siteRoot}/product/${p.id}/`;
      const img=imageSeo(p.image_url);
      setSeo(title,desc,canonical,img,'product',{
        '@context':'https://schema.org','@type':'Product','name':p.name,
        'description':p.description||desc,'image':img?[img]:undefined,
        'category':p.category,'offers':{
          '@type':'Offer','price':discountedPrice(p).toFixed(2),
          'priceCurrency':'INR',
          'availability':Number(p.stock_quantity)>0?'https://schema.org/InStock':'https://schema.org/OutOfStock',
          'url':canonical
        }
      });
      page.innerHTML=`<p><a href="/">4YOO Home</a> › Product</p>
        <h1>${escSeo(p.name)}</h1>
        ${img?`<img src="${escSeo(img)}" alt="${escSeo(p.name)}" style="max-width:360px;width:100%;height:300px;object-fit:contain">`:''}
        <p>${escSeo(p.description||'')}</p><p>Category: ${escSeo(p.category||'General')}</p>
        <h2>${moneySeo(discountedPrice(p))}</h2>${Number(p.discount_percent)>0?`<p><del>${moneySeo(p.selling_price)}</del></p>`:""}
        ${Number(p.discount_percent)>0?`<p>${Number(p.discount_percent)}% discount</p>`:''}
        <p>${Number(p.stock_quantity)>0?'Available':'Currently out of stock'}</p>
        <p>Shop: <a href="/shop/${Number(p.shop_id)}/">${escSeo(p.shop_name)}</a>${p.city?' · '+escSeo(p.city):''}</p>
        <p><a href="/">Explore more on 4YOO</a></p>`;
    } else if (kind === 'shop') {
      if (!/^\d+$/.test(value)) throw new Error('Invalid shop URL');
      const response=await fetch(`${apiRoot}/shops/${value}`);
      if(!response.ok) throw new Error('Shop not found');
      const data=await response.json(), s=data.shop, products=data.products||[];
      const rating=data.rating||{}, reviews=data.reviews||[];
      const title=`${s.shop_name} | Nearby Store on 4YOO`;
      const desc=`Explore products from ${s.shop_name}${s.city?', '+s.city:''} on 4YOO.`;
      const canonical=`${siteRoot}/shop/${s.id}/`;
      const shopImage=imageSeo(s.profile_photo_url);
      const mapsUrl=(s.latitude!=null&&s.longitude!=null)?`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(s.latitude+','+s.longitude)}`:'';
      setSeo(title,desc,canonical,shopImage,'website',{
        '@context':'https://schema.org','@type':'LocalBusiness','name':s.shop_name,
        'image':shopImage||undefined,'telephone':s.phone||undefined,
        'address':s.address?{'@type':'PostalAddress','streetAddress':s.address,'addressLocality':s.city||'','postalCode':s.pincode||'','addressCountry':'IN'}:undefined,
        'geo':(s.latitude!=null&&s.longitude!=null)?{'@type':'GeoCoordinates','latitude':s.latitude,'longitude':s.longitude}:undefined,
        'url':canonical,'aggregateRating':Number(rating.total_ratings)>0?{'@type':'AggregateRating','ratingValue':rating.average_rating,'reviewCount':rating.total_ratings}:undefined
      });
      page.innerHTML=`<section class="shop-profile-page">
        <p class="shop-breadcrumb"><a href="/">4YOO Home</a> › Shop Profile</p>
        <header class="shop-profile-hero">
          <div class="shop-profile-avatar">${shopImage?`<img src="${escSeo(shopImage)}" alt="${escSeo(s.shop_name)} profile photo">`:'<span>🏪</span>'}</div>
          <div class="shop-profile-heading"><span class="shop-profile-label">4YOO VERIFIED SHOP</span>
            <h1>${escSeo(s.shop_name)}</h1>
            <p class="shop-profile-city">${escSeo(s.city||'Local shop')}</p>
            <div class="shop-profile-rating">★ ${Number(rating.average_rating||0).toFixed(1)} <span>(${Number(rating.total_ratings||0)} ratings)</span></div>
          </div>
        </header>
        <div class="shop-profile-layout">
          <aside class="shop-profile-details"><h2>Shop information</h2>
            ${s.address?`<p><b>Address</b><br>${escSeo(s.address)}</p>`:''}
            ${s.city?`<p><b>City</b><br>${escSeo(s.city)}</p>`:''}
            ${s.pincode?`<p><b>PIN Code</b><br>${escSeo(s.pincode)}</p>`:''}
            ${s.phone?`<p><b>Contact</b><br><a href="tel:${escSeo(s.phone)}">${escSeo(s.phone)}</a></p>`:''}
            ${mapsUrl?`<a class="shop-map-button" href="${mapsUrl}" target="_blank" rel="noopener">Get directions ↗</a>`:''}
          </aside>
          <section class="shop-profile-products"><div class="shop-section-heading"><h2>Products from this shop</h2><span>${products.length} listed</span></div>
            <div class="shop-profile-product-grid">${products.length?products.map(productCard).join(''):'<p class="shop-profile-empty">No products are currently listed by this shop.</p>'}</div>
          </section>
        </div>
        <section class="shop-profile-reviews"><h2>Customer reviews</h2>
          ${reviews.length?reviews.map(r=>`<article class="shop-review"><div class="shop-review-stars">${'★'.repeat(Math.max(0,Math.min(5,Number(r.rating)||0)))}${'☆'.repeat(5-Math.max(0,Math.min(5,Number(r.rating)||0)))}</div><p>${escSeo(r.review)}</p><time>${r.created_at?new Date(r.created_at).toLocaleDateString('en-IN'):''}</time></article>`).join(''):'<p class="shop-profile-empty">No written reviews yet.</p>'}
        </section>
      </section>`;
    } else {
      const response=await fetch(`${apiRoot}/categories`);
      if(!response.ok) throw new Error('Category list unavailable');
      const data=await response.json();
      const category=data.categories.find(c=>String(c).toLowerCase()===value.toLowerCase());
      if(!category) throw new Error('Category not found');
      const title=`${category} Products | 4YOO`;
      const desc=`Browse ${category} products from approved local shops on 4YOO.`;
      const canonical=`${siteRoot}/category/${encodeURIComponent(category)}/`;
      setSeo(title,desc,canonical);
      const productsResponse=await fetch(`${apiRoot}/categories/${encodeURIComponent(category)}/products`);
      if(!productsResponse.ok) throw new Error('Category products unavailable');
      const productsData=await productsResponse.json();
      const products=productsData.products||[];
      setSeo(title,desc,canonical,null,'website',{
        '@context':'https://schema.org','@type':'CollectionPage',
        'name':title,'description':desc,'url':canonical
      });
      page.innerHTML=`<p><a href="/">4YOO Home</a> › Category</p>
        <h1>${escSeo(category)} Products</h1>
        <p>Discover ${escSeo(category)} from approved local shops.</p>
        <h2>${products.length} Products</h2>
        ${products.length?products.map(productCard).join(''):'<p>No products are currently listed in this category.</p>'}
        <p><a href="/">Browse the 4YOO marketplace</a></p>`;
    }
  } catch(error) {
    document.title='Page unavailable | 4YOO';
    page.innerHTML=`<h1>Page unavailable</h1><p>${escSeo(error.message)}</p><p><a href="/">Return to 4YOO</a></p>`;
  }
})();

init();
// CUSTOMER HELP & SUPPORT
async function loadCustomerSupportTickets() {
  const list = $('supportTicketList');
  if (!list || !requireLogin()) return;

  list.innerHTML = '<p class="muted">Loading your requests...</p>';

  try {
    const data = await api('/customer/support-tickets');
    const tickets = Array.isArray(data.tickets) ? data.tickets : [];

    if (!tickets.length) {
      list.innerHTML = '<p class="muted">No support requests yet.</p>';
      return;
    }

    const statusLabels = {
      open: 'Open',
      in_progress: 'In progress',
      resolved: 'Resolved',
      closed: 'Closed'
    };

    list.innerHTML = tickets.map(ticket => {
      const status = String(ticket.status || 'open').toLowerCase();
      const label = statusLabels[status] || status;
      const date = ticket.created_at
        ? new Date(ticket.created_at).toLocaleString()
        : '';

      return `
        <article class="support-ticket">
          <div class="support-ticket-top">
            <b>#${Number(ticket.id)} · ${esc(ticket.subject)}</b>
            <span class="support-status status-${esc(status)}">${esc(label)}</span>
          </div>
          <p>${esc(ticket.message)}</p>
          <small>${esc(date)}</small>
          ${ticket.admin_reply
            ? `<div class="support-reply"><b>4YOO Support reply</b><p>${esc(ticket.admin_reply)}</p></div>`
            : '<p class="muted support-waiting">Our support team will respond here.</p>'}
        </article>`;
    }).join('');
  } catch (error) {
    list.innerHTML = `<p class="form-message">${esc(error.message)}</p>`;
  }
}

const supportOpenButton = $('supportOpen');
if (supportOpenButton) {
  supportOpenButton.addEventListener('click', () => {
    if (!requireLogin()) return;
    openDialog('supportDialog');
    loadCustomerSupportTickets();
  });
}

const supportRefreshButton = $('supportRefresh');
if (supportRefreshButton) {
  supportRefreshButton.addEventListener('click', loadCustomerSupportTickets);
}

const supportForm = $('supportTicketForm');
if (supportForm) {
  supportForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!requireLogin()) return;

    const submit = $('supportSubmit');
    const message = $('supportMessage');
    const formData = new FormData(supportForm);
    const subject = String(formData.get('subject') || '').trim();
    const body = String(formData.get('message') || '').trim();

    if (subject.length < 3 || body.length < 3) {
      message.textContent = 'Please enter a valid subject and message.';
      return;
    }

    submit.disabled = true;
    submit.textContent = 'Submitting...';
    message.textContent = '';

    try {
      await api('/customer/support-tickets', {
        method: 'POST',
        body: JSON.stringify({ subject, message: body })
      });

      supportForm.reset();
      message.textContent = 'Your support request was submitted successfully.';
      toast('Support request submitted successfully');
      await loadCustomerSupportTickets();
    } catch (error) {
      message.textContent = error.message || 'Unable to submit your request.';
    } finally {
      submit.disabled = false;
      submit.textContent = 'Submit request';
    }
  });
}



// CUSTOMER NOTIFICATIONS CENTER
let customerNotificationsTimer = null;
async function loadCustomerNotifications() {
  const list = $('customerNotificationsList');
  if (!list || !state.token) {
    if (list) list.innerHTML = '<p class="muted">Please login to view your notifications.</p>';
    $('customerNotificationBadge').hidden = true;
    return;
  }
  try {
    const result = await api('/notifications');
    const rows = Array.isArray(result.data) ? result.data : [];
    const unread = Number(result.unread_count) || 0;
    const badge = $('customerNotificationBadge');
    badge.textContent = unread > 99 ? '99+' : String(unread);
    badge.hidden = unread < 1;
    list.innerHTML = rows.length ? rows.map(n => `
      <article class="customer-notification ${n.is_read ? 'read' : 'unread'}">
        <div><b>${esc(n.title || '4YOO Notification')}</b><p>${esc(n.message || '')}</p>
        <small>${esc(n.created_at || '')}</small></div>
        ${n.is_read ? '<span class="notification-read-label">Read</span>' : `<button type="button" class="btn btn-light" data-customer-notification-read="${Number(n.id)}">Mark read</button>`}
      </article>`).join('') : '<p class="muted">No notifications yet.</p>';
    list.querySelectorAll('[data-customer-notification-read]').forEach(button => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await api('/notifications/' + Number(button.dataset.customerNotificationRead) + '/read', { method: 'PUT' });
          await loadCustomerNotifications();
        } catch (error) { toast(error.message); button.disabled = false; }
      });
    });
  } catch (error) {
    list.innerHTML = `<p class="muted">Notifications unavailable: ${esc(error.message)}</p>`;
  }
}
const customerNotificationsOpen = $('customerNotificationsOpen');
if (customerNotificationsOpen) customerNotificationsOpen.addEventListener('click', () => {
  if (!requireLogin()) return;
  openDialog('customerNotificationsDialog');
  loadCustomerNotifications();
});
$('customerNotificationsRefresh')?.addEventListener('click', loadCustomerNotifications);
$('customerNotificationsReadAll')?.addEventListener('click', async () => {
  try {
    await api('/notifications/read-all', { method: 'PUT' });
    await loadCustomerNotifications();
    toast('Notifications marked as read');
  } catch (error) { toast(error.message); }
});
if (customerNotificationsTimer) clearInterval(customerNotificationsTimer);
customerNotificationsTimer = setInterval(() => {
  if (state.token) loadCustomerNotifications();
}, 30000);


async function loadProductReviews(productId) {
 const summaryNode=$('productReviewSummary'), list=$('productReviewsList'), wrap=$('productReviewFormWrap');
 try {
  const summary=await api(`/product-reviews/product/${productId}/summary`);
  const reviews=await api(`/product-reviews/product/${productId}`);
  if(summaryNode) summaryNode.textContent=`${Number(summary.average_rating||0).toFixed(1)} ★ · ${Number(summary.total_reviews||0)} reviews`;
  if(list) list.innerHTML=reviews.length?reviews.map(r=>`<article class="product-review-card"><div class="product-review-stars">${'★'.repeat(r.rating)}${'☆'.repeat(5-r.rating)}</div><p>${esc(r.review||'Verified purchase')}</p><small>Verified purchase · ${esc(new Date(r.created_at).toLocaleDateString())}</small></article>`).join(''):'<p class="muted">No product reviews yet.</p>';
  if(!wrap||!state.token)return;
  let mine=null; try{mine=await api(`/product-reviews/my/product/${productId}`)}catch(_){}
  const orders=await api('/sales');
  const purchase=orders.find(o=>String(o.delivery_status||'').toLowerCase()==='delivered'&&Array.isArray(o.items)&&o.items.some(i=>Number(i.product_id)===productId));
  if(!mine&&!purchase){wrap.innerHTML='<p class="muted">Only customers with a delivered purchase can review this product.</p>';return;}
  wrap.innerHTML=`<form id="productReviewForm" class="product-review-form"><h4>${mine?'Edit your review':'Rate this product'}</h4><label>Rating<select id="productReviewRating"><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option></select></label><label>Review<textarea id="productReviewText" maxlength="1000" rows="3" placeholder="Share your experience"></textarea></label><button class="btn btn-primary" type="submit">${mine?'Update review':'Submit review'}</button></form>`;
  if(mine){$('productReviewRating').value=String(mine.rating);$('productReviewText').value=mine.review||'';}
  $('productReviewForm').addEventListener('submit',async e=>{e.preventDefault();const btn=e.currentTarget.querySelector('button');btn.disabled=true;const body={rating:Number($('productReviewRating').value),review:$('productReviewText').value};try{if(mine)await api(`/product-reviews/${mine.id}`,{method:'PUT',body:JSON.stringify(body)});else await api('/product-reviews',{method:'POST',body:JSON.stringify({...body,product_id:productId,sale_id:Number(purchase.id)})});toast('Product review saved');await loadProductReviews(productId);}catch(err){toast(err.message);btn.disabled=false;}});
 } catch(err) { if(list)list.innerHTML=`<p class="muted">${esc(err.message||'Reviews unavailable')}</p>`; }
}

function aiCurrentRole(){
 return String(activePortalRole||state.user?.role||'customer').toLowerCase();
}
const aiHelpTopics={
 customer:[
  ['Find products','Ask me to find products by name, category, budget, discount or availability.'],
  ['Compare products','Ask me to compare available products and their listed prices.'],
  ['Offers & discounts','Ask about current offers and discounts shown in the 4YOO marketplace.'],
  ['My cart & orders','Ask about your cart or recent orders linked to your signed-in account.'],
  ['Payments & refunds','Ask how payments, cancellations and refunds work on 4YOO.']
 ],
 shop_owner:[
  ['My products & stock','Ask about your products, listed prices, discounts and stock.'],
  ['Manage orders','Ask for guidance on incoming orders and order status workflow.'],
  ['Sales & earnings','Ask about your sales, earnings and pending or settled amounts.'],
  ['Offers & pricing','Ask how to manage product prices, offers and discounts.'],
  ['Bank & payout help','Ask for guidance about payout profile and settlement information.']
 ],
 delivery_partner:[
  ['My deliveries','Ask about your assigned deliveries and their current status.'],
  ['Pickup & delivery','Ask for step-by-step guidance on pickup and delivery workflow.'],
  ['My earnings','Ask about your delivery earnings and settlement information.'],
  ['Payout help','Ask how to check or update your payout profile safely.'],
  ['Account help','Ask about delivery partner profile and verification guidance.']
 ]
};
let aiConversationHistory=[];
let aiConversationRole='';
let aiBusy=false;
function aiAppendMessage(message,kind='assistant'){
 const box=$('aiAssistMessages');if(!box)return;
 const item=document.createElement('div');item.className='ai-chat-bubble '+kind;item.textContent=message;box.appendChild(item);box.scrollTop=box.scrollHeight;
}
function aiSetRole(){
 const role=aiCurrentRole();
 const labels={customer:'Customer Assistant',shop_owner:'Shop Owner Assistant',delivery_partner:'Delivery Partner Assistant'};
 $('aiAssistTitle').textContent=labels[role]||'4YOO AI Assistance';
 $('aiAssistSubtitle').textContent=role==='customer'?'Your shopping assistant for products, shops, offers and orders.':role==='shop_owner'?'Your business assistant for products, stock, orders and earnings.':'Your delivery assistant for assigned orders, delivery progress and payouts.';
 const topics=aiHelpTopics[role]||aiHelpTopics.customer;
 $('aiAssistQuick').innerHTML=topics.map((x,i)=>`<button type="button" class="ai-topic-chip" data-ai-topic="${i}">${esc(x[0])}</button>`).join('');
 $('aiAssistQuick').querySelectorAll('[data-ai-topic]').forEach(btn=>btn.addEventListener('click',()=>aiAnswer(topics[Number(btn.dataset.aiTopic)][1])));
 if(aiConversationRole!==role){
  aiConversationRole=role;
  aiConversationHistory=[];
  const box=$('aiAssistMessages');
  if(box)box.innerHTML='';
  aiAppendMessage(`Hi! I'm your 4YOO ${labels[role]||'AI Assistant'}. Ask me anything about your 4YOO experience. You can chat in English or Tenglish.`);
 }
}
async function aiAnswer(question){
 const role=aiCurrentRole();
 const q=String(question||'').trim();
 if(!q||aiBusy)return;
 aiAppendMessage(q,'user');
 if(!state.token){
  aiAppendMessage('Please sign in to your 4YOO account first. Then I can securely answer role-specific questions using your 4YOO information.','assistant');
  return;
 }
 aiBusy=true;
 const send=$('aiAssistForm')?.querySelector('button[type="submit"]');
 if(send){send.disabled=true;send.textContent='Thinking…';}
 const typing=document.createElement('div');
 typing.className='ai-chat-bubble assistant ai-thinking';
 typing.textContent='4YOO AI is thinking…';
 $('aiAssistMessages')?.appendChild(typing);
 $('aiAssistMessages').scrollTop=$('aiAssistMessages').scrollHeight;
 try{
  const result=await api('/ai/help',{
   method:'POST',
   body:JSON.stringify({
    message:q,
    role,
    history:aiConversationHistory.slice(-10)
   })
  });
  typing.remove();
  const answer=String(result.message||'I could not prepare an answer right now. Please try again.');
  aiAppendMessage(answer,'assistant');
  aiConversationHistory.push({role:'user',content:q},{role:'assistant',content:answer});
  aiConversationHistory=aiConversationHistory.slice(-10);
  if(result.role&&result.role!==role){
   aiConversationRole=result.role;
   aiSetRole();
  }
 }catch(error){
  typing.remove();
  const detail=String(error?.message||'');
  if(/401|not authenticated|unauthorized/i.test(detail)){
   aiAppendMessage('Your session may have expired. Please sign in again and retry.','assistant');
  }else{
   aiAppendMessage('Sorry, 4YOO AI is temporarily unavailable. Please try again in a moment or contact 4YOO Support if the issue continues.','assistant');
  }
 }finally{
  aiBusy=false;
  if(send){send.disabled=false;send.textContent='Send';}
 }
}
$('aiAssistLauncher')?.addEventListener('click',()=>{aiSetRole();openDialog('aiAssistDialog')});
$('aiAssistForm')?.addEventListener('submit',e=>{
 e.preventDefault();
 const input=$('aiAssistInput');
 const q=input.value.trim();
 if(!q)return;
 input.value='';
 aiAnswer(q);
});

})();
