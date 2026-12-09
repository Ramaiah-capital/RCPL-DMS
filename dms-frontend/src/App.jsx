import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Routes, Route, NavLink, useNavigate, useLocation, useParams } from "react-router-dom";
import {
  LayoutDashboard, Search, Wallet, Building2, FileText, Folder, Settings as SettingsIcon,
  Upload, Plus, Menu, X, Download, Eye, Pencil, Move, Trash2, FolderPlus, ChevronRight,
  File, FileSpreadsheet, Image, RefreshCw, Database, HardDrive, Tag, CheckCircle2, AlertCircle,
  Moon, Sun, MoreHorizontal, MoreVertical, ArrowLeft, Save, UploadCloud, LogOut, Lock, Mail, ScrollText,
  Link2, ExternalLink, Users, History, CalendarDays, ShieldCheck
} from "lucide-react";
import { all, put, remove, clearStore } from "./services/db";
import { initialize, categoryDefs } from "./utils/seed";
import { saveDocument, reprocessDocument, deleteDocument } from "./services/documentService";
import { exportBackup, importBackup } from "./services/backup";
import { checkAgreementExpiry } from "./services/agreementReminder";
import { logAccess, getAccessLog, ACTIONS, ACTION_META } from "./services/auditService";
import { searchDocuments, tokenize } from "./utils/search";
import mammoth from "mammoth";
import * as XLSX from "xlsx";

const AUTH_KEY  = "dms-auth";
const USERS_KEY = "dms-users";

// Sidebar sections an employee can be given access to
const ALL_SECTIONS = [
  {id:"finance",  label:"Finance"},
  {id:"bank",     label:"Bank Details"},
  {id:"rbi",      label:"RBI Circulars"},
  {id:"other",    label:"Other Documents"},
  {id:"suresh",   label:"Suresh Folders"},
  {id:"agreement",label:"Agreement"},
];

// Default built-in accounts — these are always present
const DEFAULT_USERS = [
  {
    id:"superadmin",
    email:"adminho@gmail.com",
    password:"admin@123",
    name:"Admin",
    initials:"SA",
    role:"superadmin",   // sees everything + Admin Panel
    permissions:{ canUpload:true, canDownload:true, canPreview:true, canEdit:true, canDelete:true, sections:ALL_SECTIONS.map(s=>s.id) }
  },
  {
    id:"ramaiah",
    email:"ramaiah.ho@gmail.com",
    password:"headoffice@123",
    name:"Ramaiah HO",
    initials:"AD",
    role:"admin",        // full access, no Admin Panel
    permissions:{ canUpload:true, canDownload:true, canPreview:true, canEdit:true, canDelete:true, sections:ALL_SECTIONS.map(s=>s.id) }
  },
  {
    id:"reethesh",
    email:"reetheshho@gmail.com",
    password:"reethesh@123",
    name:"Reethesh HO",
    initials:"RE",
    role:"employee",
    permissions:{ canUpload:true, canDownload:false, canPreview:false, canEdit:false, canDelete:false, sections:["finance","bank","rbi","other"] }
  },
];

function getUsers() {
  try {
    const stored = JSON.parse(localStorage.getItem(USERS_KEY)||"[]");
    // merge: stored employees override defaults only for non-built-in ids
    const builtinIds = DEFAULT_USERS.map(u=>u.id);
    const extra = stored.filter(u=>!builtinIds.includes(u.id));
    return [...DEFAULT_USERS, ...extra];
  } catch { return DEFAULT_USERS; }
}

function saveUsers(users) {
  // only persist non-default (employee) accounts
  const builtinIds = DEFAULT_USERS.map(u=>u.id);
  localStorage.setItem(USERS_KEY, JSON.stringify(users.filter(u=>!builtinIds.includes(u.id))));
}

function LoginPage({onLogin}) {
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);

  const submit=e=>{
    e.preventDefault();
    setBusy(true);
    setError("");
    setTimeout(()=>{
      const users = getUsers();
      const user = users.find(u=>u.email===email.trim().toLowerCase()&&u.password===password);
      if(user){
        localStorage.setItem(AUTH_KEY, JSON.stringify({id:user.id, email:user.email, role:user.role, permissions:user.permissions, initials:user.initials, name:user.name}));
        onLogin(user);
      } else {
        setError("Invalid email or password. Please try again.");
      }
      setBusy(false);
    },400);
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <div className="login-logo"><Database/></div>
          <h1>Enterprise DMS</h1>
          <p>Document Management System</p>
        </div>
        <form className="login-form" onSubmit={submit}>
          <label className="login-label">
            <Mail/> Email Address
            <input
              type="email"
              value={email}
              onChange={e=>setEmail(e.target.value)}
              placeholder="ramaiah.ho@gmail.com"
              required
              autoFocus
            />
          </label>
          <label className="login-label">
            <Lock/> Password
            <input
              type="password"
              value={password}
              onChange={e=>setPassword(e.target.value)}
              placeholder="Enter your password"
              required
            />
          </label>
          {error && <div className="login-error"><AlertCircle/>{error}</div>}
          <button className="primary login-btn" disabled={busy}>
            {busy?"Signing in…":"Sign In"}
          </button>
        </form>
        <div className="login-footer">
          <HardDrive/> Local-first • No server • Browser only
        </div>
      </div>
    </div>
  );
}

const nav = [
  {to:"/",           label:"Dashboard",      icon:LayoutDashboard, section:null},
  {to:"/search",     label:"Global Search",  icon:Search,          section:null},
  {to:"/category/finance",    label:"Finance",         icon:Wallet,       section:"finance"},
  {to:"/category/agreement",  label:"Agreement",       icon:ScrollText,   section:"agreement"},
  {to:"/category/bank",       label:"Bank Details",    icon:Building2,    section:"bank"},
  {to:"/category/rbi",        label:"RBI Circulars",   icon:FileText,     section:"rbi"},
  {to:"/category/other",      label:"Other Documents", icon:Folder,       section:"other"},
  {to:"/category/suresh",     label:"Suresh Folders",  icon:Folder,       section:"suresh"},
  {to:"/settings",   label:"Settings",       icon:SettingsIcon,    section:"settings"},
];

function App() {
  const [currentUser, setCurrentUser] = useState(()=>{
    try { return JSON.parse(localStorage.getItem(AUTH_KEY)||"null"); } catch { return null; }
  });

  const [docs,setDocs]=useState([]), [folders,setFolders]=useState([]), [cats,setCats]=useState([]), [tags,setTags]=useState([]);
  const [dark,setDark]=useState(localStorage.getItem("dms-theme")==="dark"), [mobile,setMobile]=useState(false);
  const [toast,setToast]=useState(null), [refresh,setRefresh]=useState(0);

  const loggedIn = !!currentUser;
  const isSuperAdmin = currentUser?.role==="superadmin";
  const isAdmin = currentUser?.role==="admin" || isSuperAdmin;
  const perm = { ...(currentUser?.permissions || {}), isAdmin };
  const navigate = useNavigate();

  useEffect(()=>{
    const handleContextMenu = e => {
      e.preventDefault();
      if(!loggedIn) return;
      if(e.target.closest("[data-context-item]") || e.target.closest(".context-menu") || e.target.closest(".modal")) return;
      navigate(-1);
    };
    document.addEventListener("contextmenu", handleContextMenu);
    return ()=>document.removeEventListener("contextmenu", handleContextMenu);
  },[loggedIn, navigate]);

  const reminderChecked = React.useRef(false);
  const reload=()=>setRefresh(x=>x+1);
  useEffect(()=>{ if(loggedIn) initialize().then(reload) },[loggedIn]);
  useEffect(()=>{
    if(!loggedIn) return;
    Promise.all([all("documents"),all("folders"),all("categories"),all("tags")])
      .then(([d,f,c,t])=>{
        setDocs(d);setFolders(f);setCats(c);setTags(t);
        // Only run reminder check once per session, and only when docs are loaded
        if(!reminderChecked.current && d.length > 0) {
          reminderChecked.current = true;
          checkAgreementExpiry(d);
        }
      });
  },[refresh,loggedIn]);
  useEffect(()=>{ document.documentElement.dataset.theme=dark?"dark":"light"; localStorage.setItem("dms-theme",dark?"dark":"light") },[dark]);
  const notify=(message,type="success")=>{setToast({message,type});setTimeout(()=>setToast(null),3000)};

  const logout=()=>{ localStorage.removeItem(AUTH_KEY); setCurrentUser(null); };

  if(!loggedIn) return <LoginPage onLogin={u=>{ localStorage.setItem(AUTH_KEY,JSON.stringify({id:u.id,email:u.email,role:u.role,permissions:u.permissions,initials:u.initials,name:u.name})); setCurrentUser({id:u.id,email:u.email,role:u.role,permissions:u.permissions,initials:u.initials,name:u.name}); }}/>;

  return <div className="app">
    <Sidebar mobile={mobile} close={()=>setMobile(false)} user={currentUser} isSuperAdmin={isSuperAdmin}/>
    {mobile && <div className="scrim" onClick={()=>setMobile(false)}/>}
    <main className="main">
      <header className="header">
        <button className="icon-btn mobile-menu" onClick={()=>setMobile(true)}><Menu/></button>
        <div className="header-title"><span className="eyebrow">DOCUMENT MANAGEMENT</span><strong>Enterprise DMS</strong></div>
        <div className="header-actions">
          {!isAdmin && <span className="role-badge">{[perm.canUpload&&"Upload",perm.canDownload&&"Download",perm.canPreview&&"Preview"].filter(Boolean).join(" · ")||"Read Only"}</span>}
          <button className="icon-btn" title="Toggle theme" onClick={()=>setDark(!dark)}>{dark?<Sun/>:<Moon/>}</button>
          <button className="icon-btn" title="Logout" onClick={logout}><LogOut/></button>
          <div className="avatar">{currentUser.initials}</div>
        </div>
      </header>
      <div className="page"><Routes>
        <Route path="/" element={<Dashboard docs={docs} folders={folders} cats={cats} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/search" element={<SearchPage docs={docs} folders={folders} cats={cats} tags={tags} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/category/:categoryId" element={<CategoryPage docs={docs} folders={folders} cats={cats} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/folder/:folderId" element={<FolderPage docs={docs} folders={folders} cats={cats} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/document/:id" element={<DocumentPage docs={docs} folders={folders} cats={cats} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/settings" element={isAdmin?<Settings docs={docs} folders={folders} onRefresh={reload} notify={notify}/>:<AccessDenied/>}/>
        <Route path="/admin" element={isSuperAdmin?<AdminPanel notify={notify}/>:<AccessDenied/>}/>
        <Route path="/records" element={isSuperAdmin?<RecordOfAccess refresh={refresh} onRefresh={reload} notify={notify}/>:<AccessDenied/>}/>
      </Routes></div>
    </main>
    {toast && <div className={"toast "+toast.type}>{toast.type==="success"?<CheckCircle2/>:<AlertCircle/>}{toast.message}</div>}
  </div>
}

function AccessDenied(){return <div className="empty"><div className="empty-icon"><Lock/></div><h3>Access Denied</h3><p>You don't have permission to view this page.</p></div>}

function Sidebar({mobile,close,user,isSuperAdmin}) {
  const isAdminRole = user?.role==="admin"||user?.role==="superadmin";
  const sections = isAdminRole ? ALL_SECTIONS.map(s=>s.id) : (user?.permissions?.sections || []);
  const visibleNav = nav.filter(n=>{
    if(n.section===null) return true;
    if(n.section==="settings") return isAdminRole;
    return sections.includes(n.section);
  });
  return (
    <aside className={"sidebar "+(mobile?"open":"")}>
      {/* ── Brand ── */}
      <div className="brand">
        <div className="brand-mark"><Database/></div>
        <div><b>Enterprise DMS</b><span>Local Workspace</span></div>
        <button className="icon-btn close-menu" onClick={close}><X/></button>
      </div>

      {/* ── Storage pill ── */}
      <div className="storage-pill">
        <HardDrive/>
        <span><b>Browser Storage</b><small>Private • Local only</small></span>
      </div>

      {/* ── Navigation ── */}
      <nav>
        {visibleNav.map(({to,label,icon:Icon})=>(
          <NavLink key={to} to={to} onClick={close} className={({isActive})=>isActive?"active":""}>
            <Icon/><span>{label}</span>{label==="Global Search"&&<kbd>⌘K</kbd>}
          </NavLink>
        ))}
        {isSuperAdmin&&(
          <>
            <NavLink to="/admin" onClick={close} className={({isActive})=>"sidebar-admin-link "+(isActive?"active":"")}>
              <Users/><span>Accounts</span>
            </NavLink>
            <NavLink to="/records" onClick={close} className={({isActive})=>"sidebar-admin-link nav-sub "+(isActive?"active":"")}>
              <History/><span>Record of Access</span>
            </NavLink>
          </>
        )}
      </nav>

      {/* ── Bottom: User card ── */}
      <div className="sidebar-bottom">
        <div className="sidebar-user">
          <div className="sidebar-avatar">{user?.initials||"U"}</div>
          <div className="sidebar-user-info">
            <b>{user?.name||"User"}</b>
            <small>{user?.role==="superadmin"?"Super Admin":user?.role==="admin"?"Admin":"Employee"}</small>
          </div>
        </div>
      </div>
    </aside>
  );
}

const fmtSize=n=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(1)} MB`;
const fmtDate=d=>d?new Date(d).toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"}):"—";
function Dashboard({docs,folders,cats,onRefresh,notify,perm}) {
 const count=id=>docs.filter(d=>d.categoryId===id).length;
 return <><PageHeading title="Dashboard" subtitle="Overview of your locally stored organizational documents">{perm.canUpload&&<UploadButton onDone={onRefresh} notify={notify}/>}</PageHeading>
 <div className="stats">{[["Total Documents",docs.length,FileText],["Finance Documents",count("finance"),Wallet],["Bank Documents",count("bank"),Building2],["RBI Circulars",count("rbi"),FileText],["Other Documents",count("other"),Folder],["Suresh Folders",count("suresh"),Folder],["Agreements",count("agreement"),ScrollText],["Total Folders",folders.length,Folder]].map(([l,v,I])=><div className="stat" key={l}><div className="stat-icon"><I/></div><div><small>{l}</small><strong>{v}</strong></div></div>)}</div>
 <section className="panel"><div className="panel-head"><div><h2>Recent Documents</h2><p>Latest files added to this workspace</p></div><NavLink to="/search" className="text-link">View all <ChevronRight/></NavLink></div>
 {docs.length?<DocumentTable docs={[...docs].sort((a,b)=>b.uploadedAt.localeCompare(a.uploadedAt)).slice(0,8)} folders={folders} cats={cats} onRefresh={onRefresh} notify={notify} perm={perm}/>:<Empty title="No Documents" text="No documents have been uploaded yet." action={perm.canUpload&&<UploadButton compact onDone={onRefresh} notify={notify}/>}/>}</section>
 <StorageCard docs={docs}/>
 </> }

function StorageCard({docs}) { const bytes=docs.reduce((a,d)=>a+(d.fileSize||0),0); return <div className="storage-card"><div className="storage-icon"><HardDrive/></div><div className="storage-copy"><b>Estimated storage used</b><span>{fmtSize(bytes)} across {docs.length} file{docs.length===1?"":"s"}</span></div><div className="storage-track"><i style={{width:Math.min(100,bytes/(1024*1024*1024)*100)+"%"}}/></div></div> }

function PageHeading({title,subtitle,children}) {return <div className="page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div>{children&&<div className="heading-actions">{children}</div>}</div>}

function CategoryPage({docs,folders,cats,onRefresh,notify,perm}) {
  const {categoryId}=useParams();
  const [q,setQ]=useState("");
  const dq=useDeferredValue(q);
  const cat=cats.find(c=>c.id===categoryId)||categoryDefs.find(c=>c.id===categoryId);
  const fs=folders.filter(f=>f.categoryId===categoryId&&!f.parentFolderId);
  const cd=useMemo(()=>{
    const inCat=docs.filter(d=>d.categoryId===categoryId);
    return searchDocuments(inCat, dq, folders);
  },[docs,folders,categoryId,dq]);
  
  // Only show documents if there's a search query
  const showDocuments = q.trim().length > 0;
  
  return <><PageHeading title={cat?.name||"Category"} subtitle={cat?.description||"Manage organizational documents"}>
    {perm.canUpload&&categoryId==="agreement"&&<UploadButton categoryId={categoryId} asDocument onDone={onRefresh} notify={notify}/>}
    {perm.canUpload&&<UploadButton categoryId={categoryId} onDone={onRefresh} notify={notify}/>}
    {perm.canEdit&&<CreateFolder categoryId={categoryId} onDone={onRefresh} notify={notify}/>}
  </PageHeading>
 <div className="section-search"><Search/><input placeholder={`Search ${cat?.name||"documents"}...`} value={q} onChange={e=>setQ(e.target.value)}/><NavLink to="/search" className="filter-link">Advanced search</NavLink></div>
 <FolderGrid folders={fs} allFolders={folders} docs={docs} onDone={onRefresh} notify={notify} perm={perm}/>
 {showDocuments && <section className="panel"><div className="panel-head"><div><h2>Documents</h2><p>{cd.length} document{cd.length!==1?"s":""} found</p></div></div>{cd.length?<DocumentTable docs={cd} folders={folders} cats={cats} query={q} onRefresh={onRefresh} notify={notify} perm={perm}/>:<Empty title="No documents match your search" text="Try a different search term."/>}</section>}
 </> }

function getDescendantFolderIds(folderId, allFolders) {
  const ids = new Set([folderId]);
  const queue = [folderId];
  while (queue.length) {
    const curr = queue.shift();
    for (const f of allFolders) {
      if (f.parentFolderId === curr && !ids.has(f.id)) {
        ids.add(f.id);
        queue.push(f.id);
      }
    }
  }
  return ids;
}

function countFolderDocs(folderId, allFolders, docs) {
  const ids = getDescendantFolderIds(folderId, allFolders);
  return docs.filter(d => ids.has(d.subfolderId || d.folderId)).length;
}

function ContextMenu({menu,close,items}) {
  useEffect(()=>{
    if(!menu) return;
    const hide=()=>close();
    const onKey=e=>{if(e.key==="Escape")close()};
    window.addEventListener("click",hide);
    window.addEventListener("scroll",hide,true);
    window.addEventListener("keydown",onKey);
    return()=>{window.removeEventListener("click",hide);window.removeEventListener("scroll",hide,true);window.removeEventListener("keydown",onKey)};
  },[menu,close]);
  if(!menu) return null;
  const left=Math.max(8,Math.min(menu.x,window.innerWidth-168));
  const top=Math.max(8,Math.min(menu.y,window.innerHeight-96));
  return createPortal(<div className="context-menu" style={{left,top}} onClick={e=>e.stopPropagation()} onContextMenu={e=>e.preventDefault()}>
    {items.map(it=><button key={it.label} type="button" className={it.danger?"ctx-danger":""} onClick={()=>{close();it.onClick()}}>{it.icon}<span>{it.label}</span></button>)}
  </div>, document.body);
}

function RenameModal({title,initialValue,onSave,close}) {
  const [val,setVal]=useState(initialValue||"");
  const [busy,setBusy]=useState(false);
  const submit=async e=>{
    e.preventDefault();
    const next=val.trim();
    if(!next) return;
    setBusy(true);
    try{ await onSave(next); close(); }finally{ setBusy(false); }
  };
  return <div className="modal-backdrop" onClick={close}><div className="modal small-modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><b>{title}</b></div><button type="button" className="icon-btn" onClick={close}><X/></button></div><form className="modal-body" onSubmit={submit}><label>Name<input value={val} onChange={e=>setVal(e.target.value)} required autoFocus/></label><div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={busy}><Save/> {busy?"Saving…":"Save"}</button></div></form></div></div>;
}

function FolderGrid({folders,allFolders,docs,onDone,notify,perm={}}) {
  const folderList = allFolders || folders;
  const [menu,setMenu] = useState(null);
  const [renaming,setRenaming] = useState(null);

  const deleteFolderTree = async f => {
    if(!confirm(`Delete folder "${f.name}" and all subfolders/documents inside it?`)) return;
    const ids = getDescendantFolderIds(f.id, folderList);
    const toDeleteDocs = docs.filter(d => ids.has(d.subfolderId || d.folderId));
    for(const d of toDeleteDocs) await deleteDocument(d.id);
    for(const fid of ids) await remove("folders", fid);
    onDone();
    notify("Folder deleted.");
  };

  if(!folders.length) return null;
  const menuItems = menu ? [
    {label:"Rename", icon:<Pencil/>, onClick:()=>setRenaming(menu.folder)},
    ...(perm.isAdmin ? [{label:"Delete", icon:<Trash2/>, danger:true, onClick:()=>deleteFolderTree(menu.folder)}] : [])
  ] : [];

  return <>
    <div className="folder-grid">{folders.map(f=>{
      const count=countFolderDocs(f.id,folderList,docs);
      return <NavLink
        className="folder-card"
        to={"/folder/"+f.id}
        key={f.id}
        data-context-item="folder"
        onContextMenu={e=>{e.preventDefault();e.stopPropagation();setMenu({folder:f,x:e.clientX,y:e.clientY})}}
      >
        <button
          type="button"
          className="folder-dots-btn"
          title="Folder options"
          data-context-item="folder"
          onClick={e=>{e.preventDefault();e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();setMenu({folder:f,x:r.left,y:r.bottom+4})}}
        ><MoreVertical/></button>
        <div className="folder-art"><Folder/></div>
        <div><b>{f.name}</b><span>{count} document{count===1?"":"s"}</span></div>
        <ChevronRight/>
      </NavLink>;
    })}</div>
    <ContextMenu menu={menu} close={()=>setMenu(null)} items={menuItems}/>
    {renaming && <RenameModal title="Rename Folder" initialValue={renaming.name} close={()=>setRenaming(null)} onSave={async name=>{await put("folders",{...renaming,name});onDone();notify("Folder renamed.")}}/>}
  </>;
}

function FolderPage({docs,folders,cats,onRefresh,notify,perm}) {
  const {folderId}=useParams();
  const [q,setQ]=useState("");
  const dq=useDeferredValue(q);
  const folder=folders.find(f=>f.id===folderId);
  const subs=folders.filter(f=>f.parentFolderId===folderId);
  const folderTrail=useMemo(()=>{
    if(!folder) return [];
    const trail=[], seen=new Set();
    let curr=folder;
    while(curr&&!seen.has(curr.id)){
      seen.add(curr.id);
      trail.unshift(curr);
      curr=curr.parentFolderId?folders.find(f=>f.id===curr.parentFolderId):null;
    }
    return trail;
  },[folder,folders]);
  const cd=useMemo(()=>{
    const inFolder=docs.filter(d=>(d.subfolderId||d.folderId)===folderId);
    return searchDocuments(inFolder, dq, folders);
  },[docs,folders,folderId,dq]);
  if(!folder)return <Empty title="Folder not found" text="This folder does not exist."/>;
  return <><PageHeading title={folder.name} subtitle={folder.description||"Folder contents"}>
    {perm.canUpload&&folder.categoryId==="agreement"&&<UploadButton categoryId={folder.categoryId} folderId={folderId} asDocument onDone={onRefresh} notify={notify}/>}
    {perm.canUpload&&<UploadButton categoryId={folder.categoryId} folderId={folderId} onDone={onRefresh} notify={notify}/>}
    {perm.canEdit&&<CreateSubfolder parentId={folderId} categoryId={folder.categoryId} onDone={onRefresh} notify={notify}/>}
  </PageHeading>
 <div className="breadcrumbs"><NavLink to={"/category/"+folder.categoryId}>Home</NavLink>{folderTrail.map((f,i)=><React.Fragment key={f.id}><ChevronRight/>{i<folderTrail.length-1?<NavLink to={"/folder/"+f.id}>{f.name}</NavLink>:<span>{f.name}</span>}</React.Fragment>)}</div>
 {subs.length>0&&<><h2 className="section-title">Subfolders</h2><FolderGrid folders={subs} allFolders={folders} docs={docs} onDone={onRefresh} notify={notify} perm={perm}/></>}
 <div className="section-search"><Search/><input placeholder={`Search ${folder.name}...`} value={q} onChange={e=>setQ(e.target.value)}/><NavLink to="/search" className="filter-link">Advanced search</NavLink></div>
 <section className="panel"><div className="panel-head"><div><h2>Documents</h2><p>{cd.length} document{cd.length!==1?"s":""}</p></div></div>{cd.length?<DocumentTable docs={cd} folders={folders} cats={cats} query={q} onRefresh={onRefresh} notify={notify} perm={perm}/>:<Empty title={q?"No documents match your search.":"Folder is empty"} text={q?"Try a different search term.":"Upload a document to this folder."} action={!q&&perm.canUpload&&<>{folder.categoryId==="agreement"&&<UploadButton compact asDocument categoryId={folder.categoryId} folderId={folderId} onDone={onRefresh} notify={notify}/>}<UploadButton compact categoryId={folder.categoryId} folderId={folderId} onDone={onRefresh} notify={notify}/></>}/>}</section></> }

function SearchPage({docs,folders,cats,onRefresh,notify,perm}) {const [q,setQ]=useState(""),[category,setCategory]=useState(""),[type,setType]=useState(""),[status,setStatus]=useState(""); const dq=useDeferredValue(q); const results=useMemo(()=>{const x=dq.trim(); const filtered=docs.filter(d=>(!category||d.categoryId===category)&&(!type||d.fileType?.toLowerCase().includes(type.toLowerCase()))&&(!status||d.processingStatus===status)); if(!x&&!category&&!type&&!status) return [...filtered].sort((a,b)=>(b.uploadedAt||"").localeCompare(a.uploadedAt||"")).slice(0,2); return searchDocuments(filtered, x, folders)},[docs,folders,dq,category,type,status]); return <><PageHeading title="Global Search" subtitle="Search filename, extracted text, tags and metadata across every category">{perm.canUpload&&<UploadButton onDone={onRefresh} notify={notify}/>}</PageHeading>
 <div className="search-hero"><Search/><input autoFocus value={q} onChange={e=>setQ(e.target.value)} placeholder="Search documents, text, tags, circular numbers..." /></div>
 <div className="filters"><select value={category} onChange={e=>setCategory(e.target.value)}><option value="">All Categories</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><select value={type} onChange={e=>setType(e.target.value)}><option value="">All File Types</option>{["pdf","docx","xlsx","xls","jpg","jpeg","png","link"].map(x=><option key={x}>{x}</option>)}</select><select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All Statuses</option><option>Completed ✓</option><option>Linked</option><option>Text Extraction Failed</option></select><span className="result-count">{results.length} result{results.length!==1?"s":""}</span></div>
 <section className="panel"><DocumentTable docs={results} folders={folders} cats={cats} query={q} onRefresh={onRefresh} notify={notify} perm={perm}/></section></> }

function DocumentTable({docs,folders,cats,query="",onRefresh,notify,perm={}}) {
  const folderName=id=>folders.find(f=>f.id===id)?.name||"—";
  const [menu,setMenu]=useState(null);
  const [renaming,setRenaming]=useState(null);

  const deleteDoc = async d => {
    if(!confirm(`Are you sure you want to delete "${d.documentName||d.originalFilename||"this document"}"?`)) return;
    await logAccess(ACTIONS.DELETE, d);
    await deleteDocument(d.id);
    onRefresh();
    notify("Document deleted.");
  };

  const menuItems = menu ? [
    {label:"Rename", icon:<Pencil/>, onClick:()=>setRenaming(menu.doc)},
    ...(perm.isAdmin ? [{label:"Delete", icon:<Trash2/>, danger:true, onClick:()=>deleteDoc(menu.doc)}] : [])
  ] : [];

  return <div className="table-wrap"><table><thead><tr><th>Document</th><th>Category</th><th>Folder</th><th>Document Date</th><th>Type</th><th>Tags</th><th>Status</th><th></th></tr></thead><tbody>{docs.map(d=><tr key={d.id} data-context-item="doc" onContextMenu={e=>{e.preventDefault();e.stopPropagation();setMenu({doc:d,x:e.clientX,y:e.clientY})}}><td><div className="doc-name"><span className="file-icon">{iconFor(d)}</span><div><NavLink to={"/document/"+d.id}>{highlight(d.documentName||d.originalFilename||d.linkUrl,query)}</NavLink><small>{d.isLink?(d.linkType==="drive"?"Drive Link":"External Link"):fmtSize(d.fileSize)} • Added {fmtDate(d.uploadedAt)}</small></div></div></td><td>{cats.find(c=>c.id===d.categoryId)?.name||d.categoryId}</td><td>{folderName(d.subfolderId||d.folderId)}</td><td>{fmtDate(d.documentDate)}</td><td><span className="type">{extOf(d)}</span></td><td><div className="tag-row">{(d.tags||[]).slice(0,3).map(t=><span className="tag" key={t}><Tag/>{t}</span>)}</div></td><td><span className={"status "+(d.processingStatus==="Completed ✓"||d.processingStatus==="Linked"?"done":"warn")}>{d.processingStatus}</span></td><td><div className="row-actions">{perm.canPreview&&<NavLink title="View" to={"/document/"+d.id}><Eye/></NavLink>}{d.isLink?perm.canPreview&&<button title="Open Link" onClick={()=>openLink(d)}><ExternalLink/></button>:perm.canDownload&&<button title="Download" onClick={()=>downloadDoc(d)}><Download/></button>}<button type="button" title="Options" data-context-item="doc" onClick={e=>{e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();setMenu({doc:d,x:r.right-160,y:r.bottom+4})}}><MoreVertical/></button></div></td></tr>)}</tbody></table>{!docs.length&&<Empty title="No documents found" text="No documents match your current search or filters."/>}<ContextMenu menu={menu} close={()=>setMenu(null)} items={menuItems}/>{renaming&&<RenameModal title="Rename Document" initialValue={renaming.documentName||renaming.originalFilename} close={()=>setRenaming(null)} onSave={async name=>{await put("documents",{...renaming,documentName:name,updatedAt:new Date().toISOString()});onRefresh();notify("Document renamed.")}}/>}</div>
}

function highlight(text,q){
  if(!q||!text)return text;
  const tokens=tokenize(q).filter(t=>t.length>=2);
  if(!tokens.length)return text;
  const re=new RegExp(`(${tokens.map(escapeReg).join("|")})`,"ig");
  const parts=text.split(re);
  return parts.map((p,i)=>tokens.some(t=>p.toLowerCase()===t)?<mark key={i}>{p}</mark>:p);
}
const escapeReg=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
function iconFor(d){
  if(d?.isLink){
    if(d.linkType==="image") return <Image/>;
    if(d.linkType==="drive") return <Link2/>;
    return <ExternalLink/>;
  }
  const name=d?.originalFilename||d||"";
  const e=name.split(".").pop()?.toLowerCase();
  return ["xls","xlsx"].includes(e)?<FileSpreadsheet/>:["jpg","jpeg","png","gif","webp","bmp","svg"].includes(e)?<Image/>:<File/>;
}
function extOf(d){
  if(d?.isLink) return (d.linkType||"link").toUpperCase();
  return (d?.originalFilename?.split(".").pop()||"file").toUpperCase();
}
function downloadDoc(d){
  // Record who downloaded this document before handing it to the browser.
  logAccess(d?.isLink?ACTIONS.OPEN:ACTIONS.DOWNLOAD, d);
  if(d?.isLink){ window.open(d.linkUrl,"_blank","noopener,noreferrer"); return; }
  const a=document.createElement("a");a.href=URL.createObjectURL(d.fileBlob);a.download=d.originalFilename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function openLink(d){
  if(d?.linkUrl){ logAccess(ACTIONS.OPEN, d); window.open(d.linkUrl,"_blank","noopener,noreferrer"); }
}

function DocumentPage({docs,folders,cats,onRefresh,notify,perm={}}) {const {id}=useParams(); const d=docs.find(x=>x.id===id); const [editing,setEditing]=useState(false); const [preview,setPreview]=useState(false); const [busy,setBusy]=useState(false); if(!d)return <Empty title="Document not found" text="The document may have been deleted."/>; const folder=folders.find(f=>f.id===d.folderId); const ext=d.isLink?(d.linkType||"link"):d.originalFilename.split(".").pop().toLowerCase();
 const saveMeta=async e=>{e.preventDefault(); const fd=new FormData(e.currentTarget); Object.assign(d,{documentName:fd.get("name"),documentDate:fd.get("date"),tags:fd.get("tags").split(",").map(x=>x.trim()).filter(Boolean),updatedAt:new Date().toISOString()}); if(d.isLink&&fd.get("linkUrl"))d.linkUrl=fd.get("linkUrl"); if(d.categoryId==="agreement")Object.assign(d,{applicationStartDate:fd.get("appStart"),applicationEndDate:fd.get("appEnd"),agreementType:fd.get("agreementType"),partyToAgreement:fd.get("agreementParty")}); await put("documents",d); setEditing(false); onRefresh(); notify("Document information updated.");};
 const removeIt=async()=>{if(confirm("Are you sure you want to delete this document?")){await logAccess(ACTIONS.DELETE, d);await deleteDocument(d.id);onRefresh();notify("Document deleted.");}}
 const reprocess=async()=>{if(d.isLink){notify("Links cannot be reprocessed.","error");return;} setBusy(true); await reprocessDocument(d,s=>{}); setBusy(false); onRefresh(); notify(d.processingStatus==="Completed ✓"?"Text extraction completed.":"Text extraction failed.","success");};
 return <><div className="breadcrumbs"><NavLink to={"/category/"+d.categoryId}>Workspace</NavLink><ChevronRight/><span>{folder?.name||"Folder"}</span><ChevronRight/><span>{d.documentName}</span></div>
 <div className="detail-layout"><section className="panel detail"><div className="detail-top"><div className="large-file-icon">{iconFor(d)}</div><div><span className="type">{ext.toUpperCase()}</span><h1>{d.documentName}</h1><p>{d.isLink?(d.linkUrl||"External link"):(d.originalFilename)}</p></div><div className="detail-actions">
 {d.isLink?(<>{perm.canPreview&&<button className="secondary" onClick={()=>setPreview(true)}><Eye/> Preview</button>}{perm.canPreview&&<button className="secondary" onClick={()=>openLink(d)}><ExternalLink/> Open Link</button>}</>):(<>{perm.canPreview&&<button className="secondary" onClick={()=>setPreview(true)}><Eye/> Preview</button>}{perm.canDownload&&<button className="secondary" onClick={()=>downloadDoc(d)}><Download/> Download</button>}</>)}
 {perm.canEdit&&<button className="secondary" onClick={()=>setEditing(!editing)}><Pencil/> Edit</button>}
 {perm.canDelete&&<button className="danger ghost" onClick={removeIt}><Trash2/></button>}
 </div></div>
 {perm.canEdit&&editing?<form className="edit-form" onSubmit={saveMeta}><label>Document Name<input name="name" defaultValue={d.documentName} required/></label><label>Document Date<input type="date" name="date" defaultValue={d.documentDate} required/></label><label>Tags<input name="tags" defaultValue={(d.tags||[]).join(", ")}/></label>{d.isLink&&<label style={{gridColumn:"1/-1"}}>Link URL<input name="linkUrl" defaultValue={d.linkUrl} required/></label>}{d.categoryId==="agreement"&&<><label>Application Start Date<input type="date" name="appStart" defaultValue={d.applicationStartDate} required/></label><label>Application End Date<input type="date" name="appEnd" defaultValue={d.applicationEndDate} required/></label><label>Type of Agreement<input name="agreementType" defaultValue={d.agreementType} required/></label><label>Party to the Agreement<input name="agreementParty" defaultValue={d.partyToAgreement} required/></label></>}<button className="primary"><Save/> Save Changes</button></form>:<div className="metadata-grid">{[["Document Date",fmtDate(d.documentDate)],["Category",cats.find(c=>c.id===d.categoryId)?.name],["Folder",folder?.name],["Subfolder",folders.find(f=>f.id===d.subfolderId)?.name||"—"],["File Type",ext.toUpperCase()],["File Size",d.isLink?"—":fmtSize(d.fileSize)],["Uploaded",fmtDate(d.uploadedAt)],["Status",d.processingStatus]].map(([a,b])=><div key={a}><small>{a}</small><b>{b||"—"}</b></div>)}{d.categoryId==="agreement"&&<><div><small>Agreement Type</small><b>{d.agreementType||"—"}</b></div><div><small>Party to Agreement</small><b>{d.partyToAgreement||"—"}</b></div><div><small>Application Start Date</small><b>{fmtDate(d.applicationStartDate)}</b></div><div><small>Application End Date</small><b>{fmtDate(d.applicationEndDate)}</b></div></>}{d.isLink&&<><div><small>Link Type</small><b>{(d.linkType||"link").toUpperCase()}</b></div><div style={{gridColumn:"1/-1"}}><small>Link URL</small><b style={{wordBreak:"break-all"}}>{d.linkUrl}</b></div></>}</div>}
 <div className="tag-section"><b>Tags</b><div className="tag-row">{(d.tags||[]).map(t=><span className="tag" key={t}><Tag/>{t}</span>)}{!(d.tags||[]).length&&<span className="muted">No tags</span>}</div></div>
 {perm.canEdit&&!d.isLink&&<div className="extracted"><div><h2>Extracted Text</h2><span className={"status "+(d.extractedText?"done":"warn")}>{d.extractedText?"Searchable":"Not available"}</span></div><pre>{d.extractedText||"No extracted text is currently available for this document."}</pre><button className="secondary" disabled={busy} onClick={reprocess}><RefreshCw/> {busy?"Processing…":"Reprocess OCR / Text"}</button></div>}
 </section></div>{preview&&<PreviewModal d={d} ext={ext} close={()=>setPreview(false)}/>}</> }

function PreviewModal({d,ext,close}) {
  const [docxContent, setDocxContent] = useState('');
  const [excelData, setExcelData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [url, setUrl] = useState("");

  // Create object URL once and revoke on unmount
  useEffect(() => {
    if(!d.fileBlob){setUrl(d.linkUrl||"");return;} const objectUrl = URL.createObjectURL(d.fileBlob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [d.fileBlob]);

  useEffect(()=>{
    if(!d.fileBlob) return;
    if (ext === "docx") {
      setLoading(true);
      d.fileBlob.arrayBuffer().then(arrayBuffer => {
        return mammoth.convertToHtml({arrayBuffer});
      }).then(result => {
        setDocxContent(result.value);
        setLoading(false);
      }).catch(error => {
        console.error('DOCX preview error:', error);
        setDocxContent('<p>Failed to load document content. This may not be a valid DOCX file.</p>');
        setLoading(false);
      });
    } else if (["xls", "xlsx"].includes(ext)) {
      setLoading(true);
      d.fileBlob.arrayBuffer().then(buffer => {
        const workbook = XLSX.read(buffer, {type: 'array'});
        const sheets = {};
        workbook.SheetNames.forEach(name => {
          sheets[name] = XLSX.utils.sheet_to_html(workbook.Sheets[name]);
        });
        setExcelData(sheets);
        setLoading(false);
      }).catch(error => {
        console.error('Excel preview error:', error);
        setExcelData({'Error': '<p>Failed to load spreadsheet. This may not be a valid Excel file.</p>'});
        setLoading(false);
      });
    }
  }, [ext, d.fileBlob]);
  
  return (
    <div className="modal-backdrop">
      <div className="modal preview-modal">
        <div className="modal-head">
          <div><b>Preview</b><span>{d.originalFilename}</span></div>
          <button className="icon-btn" onClick={close}><X/></button>
        </div>
        <div className="preview-body">
          {d.isLink ? (d.linkType==="image" ? (<div className="image-preview"><img src={d.linkUrl} alt={d.documentName} className="preview-image"/></div>) : (<div className="preview-fallback"><ExternalLink/><h3>External link</h3><p>This document is stored at an external link.</p><a className="primary" href={d.linkUrl} target="_blank" rel="noreferrer"><ExternalLink/> Open Link</a></div>)) : loading || !url ? (
            <div className="preview-loading">
              <div className="loading-spinner"></div>
              <p>Loading preview...</p>
            </div>
          ) : ext === "pdf" ? (
            <iframe src={url} title="PDF preview" className="pdf-preview"/>
          ) : ["jpg","jpeg","png","gif","webp","bmp"].includes(ext) ? (
            <div className="image-preview">
              <img src={url} alt={d.documentName} className="preview-image"/>
            </div>
          ) : ext === "docx" ? (
            <div className="docx-preview" dangerouslySetInnerHTML={{__html: docxContent}} />
          ) : ["xls", "xlsx"].includes(ext) ? (
            <div className="excel-preview">
              {excelData && Object.keys(excelData).map(sheetName => (
                <div key={sheetName} className="excel-sheet">
                  <h4 className="sheet-title">Sheet: {sheetName}</h4>
                  <div className="sheet-content" dangerouslySetInnerHTML={{__html: excelData[sheetName]}} />
                </div>
              ))}
            </div>
          ) : ext === "txt" ? (
            <pre className="text-preview">{d.extractedText}</pre>
          ) : (
            <div className="preview-fallback">
              <FileText/>
              <h3>Browser preview</h3>
              <p>A native preview is not available for this file type.</p>
              <button className="primary" onClick={()=>downloadDoc(d)}>
                <Download/> Download original
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function UploadButton({categoryId,folderId,compact,asDocument,onDone,notify}) {
  const [open,setOpen]=useState(false);
  const label=asDocument||categoryId!=="agreement"?"Document":"Agreement";
  return <>
    <button className={compact?"secondary":"primary"} onClick={()=>setOpen(true)}>
      <Upload/> {compact?`Upload ${label}`:`+ Upload ${label}`}
    </button>
    {open && (asDocument
      ? <UploadModal categoryId={categoryId} folderId={folderId} documentOnly close={()=>setOpen(false)} onDone={onDone} notify={notify}/>
      : categoryId==="agreement"
        ? <AgreementUploadModal categoryId={categoryId} folderId={folderId} close={()=>setOpen(false)} onDone={onDone} notify={notify}/>
        : <UploadModal categoryId={categoryId} folderId={folderId} close={()=>setOpen(false)} onDone={onDone} notify={notify}/>
    )}
  </>
}

/* ── Agreement-only upload modal ─────────────────────────── */
function AgreementUploadModal({categoryId,folderId,close,onDone,notify}) {
  const [file,setFile]             = useState(null);
  const [folders,setFolders]       = useState([]);
  const [folder,setFolder]         = useState(folderId||"");
  const [sub,setSub]               = useState("");
  const [agreementName,setAgreementName] = useState("");
  const [appStart,setAppStart]     = useState("");
  const [appEnd,setAppEnd]         = useState("");
  const [agreementType,setAgreementType] = useState("");
  const [agreementParty,setAgreementParty] = useState("");
  const [busy,setBusy]             = useState(false);
  const [status,setStatus]         = useState("");

  useEffect(()=>{
    all("folders").then(f=>{
      setFolders(f);
      if(!folderId) setFolder(f.find(x=>x.categoryId==="agreement"&&!x.parentFolderId)?.id||"");
    });
  },[]);

  const mainFolders = folders.filter(f=>f.categoryId==="agreement"&&!f.parentFolderId);
  const subFolders  = folders.filter(f=>f.parentFolderId===folder);

  const submit = async e => {
    e.preventDefault();
    if(!file)           return notify("Please select a file.","error");
    if(!folder)         return notify("Please select a folder.","error");
    if(!agreementName.trim()) return notify("Please enter the agreement name.","error");
    if(!appStart||!appEnd)    return notify("Please fill in start and end dates.","error");
    if(appEnd<appStart)       return notify("End date must be after start date.","error");
    if(!agreementType.trim()) return notify("Please enter the type of agreement.","error");
    if(!agreementParty.trim())return notify("Please enter the party to the agreement.","error");

    const metadata = {
      documentName:      agreementName.trim(),
      documentDate:      appStart,
      categoryId:        "agreement",
      folderId:          folder,
      subfolderId:       sub||null,
      tags:              [],
      applicationStartDate: appStart,
      applicationEndDate:   appEnd,
      agreementType:     agreementType.trim(),
      partyToAgreement:  agreementParty.trim(),
    };
    setBusy(true);
    try {
      await saveDocument({file, metadata, onStatus:setStatus});
      notify("Agreement uploaded successfully.");
      onDone(); close();
    } catch(err) {
      notify(err.message||"Upload failed.","error");
    } finally { setBusy(false); }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal agr-modal">
        <div className="modal-head">
          <div><ScrollText style={{display:"inline",width:16,marginRight:6,color:"#e63847"}}/><b>Upload Agreement</b><span>Fill in the agreement details below</span></div>
          <button className="icon-btn" onClick={close}><X/></button>
        </div>
        <form onSubmit={submit} className="modal-body">

          {/* File drop */}
          <label className="dropzone">
            {file
              ? <><CheckCircle2/><b>{file.name}</b><span>{fmtSize(file.size)} • click to replace</span></>
              : <><UploadCloud/><b>Drop the agreement file here</b><span>or click to browse • PDF, DOCX, XLSX, JPG, PNG</span></>
            }
            <input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
              onChange={e=>{const f=e.target.files[0];setFile(f);if(f&&!agreementName)setAgreementName(f.name.replace(/\.[^.]+$/,""));}}/>
          </label>

          {/* Agreement fields */}
          <div className="form-grid">
            <label style={{gridColumn:"1/-1"}}>
              Agreement Name
              <input value={agreementName} onChange={e=>setAgreementName(e.target.value)} placeholder="e.g. Service Agreement with ABC Ltd" required/>
            </label>
            <label>
              Agreement Start Date
              <input type="date" value={appStart} onChange={e=>setAppStart(e.target.value)} required/>
            </label>
            <label>
              Agreement End Date
              <input type="date" value={appEnd} onChange={e=>setAppEnd(e.target.value)} required/>
            </label>
            <label>
              Type of Agreement
              <input value={agreementType} onChange={e=>setAgreementType(e.target.value)} placeholder="e.g. MOU, Lease, Service Agreement" required/>
            </label>
            <label>
              Party to the Agreement
              <input value={agreementParty} onChange={e=>setAgreementParty(e.target.value)} placeholder="e.g. ABC Pvt Ltd" required/>
            </label>
            {!folderId&&<>
              <label>
                Folder
                <select value={folder} onChange={e=>{setFolder(e.target.value);setSub("");}} required>
                  <option value="">Select folder</option>
                  {mainFolders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
              <label>
                Subfolder <span style={{fontWeight:400,color:"#98a2b3"}}>(optional)</span>
                <select value={sub} onChange={e=>setSub(e.target.value)}>
                  <option value="">No subfolder</option>
                  {subFolders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
            </>}
          </div>

          {status && <div className="processing"><RefreshCw className="spin"/>{status}</div>}
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={close}>Cancel</button>
            <button className="primary" disabled={busy||!file}>{busy?"Processing…":"Upload Agreement"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── Generic upload modal (all other sections) ───────────── */
function UploadModal({categoryId,folderId,documentOnly=false,close,onDone,notify}) {const [file,setFile]=useState(null),[cats,setCats]=useState([]),[folders,setFolders]=useState([]),[sub,setSub]=useState(""),[tags,setTags]=useState(""),[name,setName]=useState(""),[date,setDate]=useState(new Date().toISOString().slice(0,10)),[cat,setCat]=useState(categoryId||"finance"),[folder,setFolder]=useState(folderId||""),[busy,setBusy]=useState(false),[status,setStatus]=useState(""),[appStart,setAppStart]=useState(""),[appEnd,setAppEnd]=useState(""),[agreementType,setAgreementType]=useState(""),[agreementParty,setAgreementParty]=useState("");
 useEffect(()=>{Promise.all([all("categories"),all("folders")]).then(([c,f])=>{setCats(c);setFolders(f); if(!categoryId){setCat(c[0]?.id||"");setFolder(f.find(x=>x.categoryId===c[0]?.id&&!x.parentFolderId)?.id||"")}})},[]);
 useEffect(()=>{if(categoryId)setFolder(folderId||folders.find(f=>f.categoryId===categoryId&&!f.parentFolderId)?.id||"")},[categoryId,folderId,folders]);
 const main=folders.filter(f=>f.categoryId===cat&&!f.parentFolderId), subs=folders.filter(f=>f.parentFolderId===folder);
 const submit=async e=>{e.preventDefault(); if(!file||!folder)return notify("Please select a file and folder.","error");
    if(cat==="agreement"&&!documentOnly){
      if(!appStart||!appEnd||!agreementType.trim()||!agreementParty.trim())return notify("Please fill in all agreement details.","error");
      if(appEnd<appStart)return notify("Application end date must be after the start date.","error");
    }
    const metadata={documentName:name||file.name,documentDate:date,categoryId:cat,folderId:folder,subfolderId:sub,tags:tags.split(",").map(x=>x.trim()).filter(Boolean)};
    if(cat==="agreement"&&!documentOnly)Object.assign(metadata,{applicationStartDate:appStart,applicationEndDate:appEnd,agreementType:agreementType.trim(),partyToAgreement:agreementParty.trim()});
    setBusy(true); try{await saveDocument({file,metadata,onStatus:setStatus}); notify("Document uploaded successfully."); onDone(); close()}catch(err){notify(err.message||"Upload failed.","error")}finally{setBusy(false)}};
 return <div className="modal-backdrop"><div className="modal"><div className="modal-head"><div><b>Upload Document</b><span>Save a file to this browser workspace</span></div><button className="icon-btn" onClick={close}><X/></button></div><form onSubmit={submit} className="modal-body"><label className="dropzone">{file?<><CheckCircle2/><b>{file.name}</b><span>{fmtSize(file.size)} • click to replace</span></>:<><UploadCloud/><b>Drop a document here</b><span>or click to browse • PDF, DOCX, XLSX, JPG, PNG</span></>}<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png" onChange={e=>{const f=e.target.files[0];setFile(f);if(f&&!name)setName(f.name.replace(/\.[^.]+$/,""))}}/></label>
 <div className="form-grid"><label>Document Name<input value={name} onChange={e=>setName(e.target.value)} required/></label><label>Document Date<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label>{!folderId&&<><label>Category<select value={cat} onChange={e=>{setCat(e.target.value);setFolder("")}}>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Main Folder<select value={folder} onChange={e=>{setFolder(e.target.value);setSub("")}} required><option value="">Select folder</option>{main.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>Subfolder (optional)<select value={sub} onChange={e=>setSub(e.target.value)}><option value="">No subfolder</option>{subs.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label></>}<label>Tags<input value={tags} onChange={e=>setTags(e.target.value)} placeholder="Board, Compliance, 2026"/></label>
 {cat==="agreement"&&!documentOnly&&<>
   <label>Application Start Date<input type="date" value={appStart} onChange={e=>setAppStart(e.target.value)} required/></label>
   <label>Application End Date<input type="date" value={appEnd} onChange={e=>setAppEnd(e.target.value)} required/></label>
   <label>Type of Agreement<input value={agreementType} onChange={e=>setAgreementType(e.target.value)} placeholder="e.g. Service, NDA, Lease" required/></label>
   <label>Party to the Agreement<input value={agreementParty} onChange={e=>setAgreementParty(e.target.value)} placeholder="e.g. Vendor / Partner name" required/></label>
 </>}
 </div>
 {status&&<div className="processing"><RefreshCw className="spin"/>{status}</div>}<div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={busy||!file}>{busy?"Processing…":"Upload & Process"}</button></div></form></div></div> }

function CreateFolder({categoryId,onDone,notify}) {const [open,setOpen]=useState(false); return <>{<button className="secondary" onClick={()=>setOpen(true)}><FolderPlus/> Create Folder</button>}{open&&<FolderModal categoryId={categoryId} close={()=>setOpen(false)} onDone={onDone} notify={notify}/>}</>}
function CreateSubfolder({parentId,categoryId,onDone,notify}) {const [open,setOpen]=useState(false); return <>{<button className="secondary" onClick={()=>setOpen(true)}><Plus/> Create Subfolder</button>}{open&&<FolderModal categoryId={categoryId} parentId={parentId} close={()=>setOpen(false)} onDone={onDone} notify={notify}/>}</>}
function FolderModal({categoryId,parentId,close,onDone,notify}) {const submit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);await put("folders",{id:crypto.randomUUID(),name:f.get("name"),categoryId,parentFolderId:parentId||null,description:f.get("description")||"",createdAt:new Date().toISOString()});onDone();notify(parentId?"Subfolder created successfully.":"Folder created successfully.");close()};return <div className="modal-backdrop"><div className="modal small-modal"><div className="modal-head"><div><b>{parentId?"Create Subfolder":"Create New Folder"}</b><span>Folders are persisted locally</span></div><button className="icon-btn" onClick={close}><X/></button></div><form className="modal-body" onSubmit={submit}><label>Folder Name<input name="name" required autoFocus/></label><label>Description<textarea name="description" rows="3"/></label><div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary"><Plus/> Create</button></div></form></div></div>}

function Empty({title,text,action}){return <div className="empty"><div className="empty-icon"><Folder/></div><h3>{title}</h3><p>{text}</p>{action}</div>}
function Settings({docs,folders,onRefresh,notify}) {const [importing,setImporting]=useState(false);const bytes=docs.reduce((a,d)=>a+(d.fileSize||0),0);const doExport=async()=>{const blob=await exportBackup();const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`dms-backup-${new Date().toISOString().slice(0,10)}.zip`;a.click();notify("Backup exported successfully.");}; const doImport=async e=>{const f=e.target.files[0];if(!f)return;setImporting(true);try{await importBackup(f);onRefresh();notify("Backup imported successfully.")}catch(err){notify("Import failed: "+err.message,"error")}finally{setImporting(false)}};const clear=async()=>{if(confirm("This will permanently clear all local DMS data. Continue?")){for(const s of ["documents","folders","categories","tags","settings","auditLog"])await clearStore(s);localStorage.removeItem("dms-theme");location.reload()}};return <><PageHeading title="Settings" subtitle="Manage local storage, backup and application preferences"/><div className="settings-grid"><section className="panel setting"><div className="setting-icon"><HardDrive/></div><div><h2>Storage</h2><p>Documents are stored in IndexedDB. Preferences use LocalStorage.</p><div className="setting-metrics"><b>{fmtSize(bytes)}<small>Estimated used</small></b><b>{docs.length}<small>Documents</small></b><b>{folders.length}<small>Folders</small></b></div></div></section><section className="panel setting"><div className="setting-icon"><Download/></div><div><h2>Export DMS Data</h2><p>Download metadata, folders, tags, extracted text and original files as a ZIP backup.</p><button className="primary" onClick={doExport}><Download/> Export Backup</button></div></section><section className="panel setting"><div className="setting-icon"><UploadCloud/></div><div><h2>Import DMS Backup</h2><p>Restore a previously exported DMS ZIP into this browser.</p><label className="secondary file-button"><Upload/> {importing?"Importing…":"Choose Backup"}<input type="file" accept=".zip" onChange={doImport}/></label></div></section><section className="panel setting danger-setting"><div className="setting-icon"><Trash2/></div><div><h2>Clear Local Data</h2><p>Delete every locally stored document, folder and configuration.</p><button className="danger" onClick={clear}><Trash2/> Clear Local Data</button></div></section></div><div className="local-notice"><Database/><div><b>Local Demo Workspace</b><p>This DMS has no backend authentication or cloud security. Data lives in the current browser profile. Export backups regularly.</p></div></div></>}

function AdminPanel({notify}) {
  const [users, setUsers] = useState(()=>getUsers().filter(u=>u.role==="employee"));
  const [showModal, setShowModal] = useState(false);
  const [editUser, setEditUser] = useState(null);

  const refresh = () => setUsers(getUsers().filter(u=>u.role==="employee"));

  const deleteUser = (id) => {
    if(!confirm("Delete this account?")) return;
    const all = getUsers().filter(u=>u.id!==id);
    saveUsers(all);
    refresh();
    notify("Account deleted.");
  };

  return <>
    <PageHeading title="Admin Panel" subtitle="Manage employee accounts and their permissions">
      <button className="primary" onClick={()=>{setEditUser(null);setShowModal(true);}}><Plus/> Create Account</button>
    </PageHeading>

    <section className="panel">
      <div className="panel-head"><div><h2>Employee Accounts</h2><p>{users.length} account{users.length!==1?"s":""}</p></div></div>
      {users.length===0
        ? <Empty title="No employee accounts" text="Create an account to get started."/>
        : <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Sections</th><th>Permissions</th><th></th></tr></thead><tbody>
          {users.map(u=><tr key={u.id}>
            <td><div className="doc-name"><span className="file-icon" style={{background:"#e8f0fe",color:"#1a73e8"}}><b style={{fontSize:10}}>{u.initials}</b></span><div><b style={{fontSize:11,color:"#000"}}>{u.name}</b><small>{u.email}</small></div></div></td>
            <td><small>{u.email}</small></td>
            <td><div className="tag-row">{(u.permissions.sections||[]).map(s=><span className="tag" key={s}>{ALL_SECTIONS.find(x=>x.id===s)?.label||s}</span>)}</div></td>
            <td><div className="tag-row">
              {u.permissions.canUpload&&<span className="tag" style={{background:"#e8f5e9",color:"#2e7d32"}}>Upload</span>}
              {u.permissions.canDownload&&<span className="tag" style={{background:"#e3f2fd",color:"#1565c0"}}>Download</span>}
              {u.permissions.canPreview&&<span className="tag" style={{background:"#f3e5f5",color:"#6a1b9a"}}>Preview</span>}
              {u.permissions.canEdit&&<span className="tag" style={{background:"#fff3e0",color:"#e65100"}}>Edit</span>}
              {u.permissions.canDelete&&<span className="tag" style={{background:"#fce4ec",color:"#b71c1c"}}>Delete</span>}
            </div></td>
            <td><div className="row-actions">
              <button title="Edit" onClick={()=>{setEditUser(u);setShowModal(true);}}><Pencil/></button>
              <button title="Delete" onClick={()=>deleteUser(u.id)}><Trash2/></button>
            </div></td>
          </tr>)}
        </tbody></table></div>
      }
    </section>

    {showModal&&<UserModal user={editUser} onClose={()=>setShowModal(false)} onSave={(u)=>{
      const all = getUsers();
      const idx = all.findIndex(x=>x.id===u.id);
      if(idx>=0) all[idx]=u; else all.push(u);
      saveUsers(all);
      refresh();
      setShowModal(false);
      notify(editUser?"Account updated.":"Account created.");
    }}/>}
  </>;
}

function UserModal({user, onClose, onSave}) {
  const isEdit = !!user;
  const [name,     setName]     = useState(user?.name||"");
  const [email,    setEmail]    = useState(user?.email||"");
  const [password, setPassword] = useState(user?.password||"");
  const [initials, setInitials] = useState(user?.initials||"");
  const [perm, setPerm] = useState(user?.permissions || {
    canUpload:false, canDownload:false, canPreview:false, canEdit:false, canDelete:false,
    sections:[]
  });

  const toggle = (key) => setPerm(p=>({...p, [key]:!p[key]}));
  const toggleSection = (id) => setPerm(p=>({...p, sections: p.sections.includes(id) ? p.sections.filter(s=>s!==id) : [...p.sections,id]}));

  const submit = e => {
    e.preventDefault();
    if(!email||!password||!name) return;
    // check duplicate email (skip self)
    const existing = getUsers().find(u=>u.email===email.trim().toLowerCase()&&u.id!==user?.id);
    if(existing){alert("An account with this email already exists.");return;}
    onSave({
      id: user?.id || crypto.randomUUID(),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
      initials: initials.trim().toUpperCase().slice(0,2) || name.trim().slice(0,2).toUpperCase(),
      role: "employee",
      permissions: perm
    });
  };

  return <div className="modal-backdrop"><div className="modal" style={{width:"min(620px,100%)"}}>
    <div className="modal-head"><div><b>{isEdit?"Edit Account":"Create Employee Account"}</b><span>Set login credentials and permissions</span></div><button className="icon-btn" onClick={onClose}><X/></button></div>
    <form className="modal-body" onSubmit={submit}>
      <div className="form-grid">
        <label>Full Name<input value={name} onChange={e=>setName(e.target.value)} required placeholder="e.g. John Doe"/></label>
        <label>Initials (2 chars)<input value={initials} onChange={e=>setInitials(e.target.value)} placeholder="e.g. JD" maxLength={2}/></label>
        <label>Email Address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="john@company.com"/></label>
        <label>Password<input type="text" value={password} onChange={e=>setPassword(e.target.value)} required placeholder="Set a password"/></label>
      </div>

      <div className="admin-section-title">Sidebar Access</div>
      <div className="perm-grid">
        {ALL_SECTIONS.map(s=><label key={s.id} className="perm-check">
          <input type="checkbox" checked={perm.sections.includes(s.id)} onChange={()=>toggleSection(s.id)}/>
          <span>{s.label}</span>
        </label>)}
      </div>

      <div className="admin-section-title">Document Permissions</div>
      <div className="perm-grid">
        {[["canUpload","Can Upload"],["canDownload","Can Download"],["canPreview","Can Preview"],["canEdit","Can Edit Metadata"],["canDelete","Can Delete"]].map(([key,label])=><label key={key} className="perm-check">
          <input type="checkbox" checked={!!perm[key]} onChange={()=>toggle(key)}/>
          <span>{label}</span>
        </label>)}
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button className="primary">{isEdit?"Save Changes":"Create Account"}</button>
      </div>
    </form>
  </div></div>;
}

/* ─────────────────────────────────────────────────────────────
   Record of Access — an audit trail of who downloaded, opened
   or deleted each document. Only Super Admins can reach this page.
   ───────────────────────────────────────────────────────────── */
const fmtDateTime = iso => iso ? new Date(iso).toLocaleString("en-IN",{
  day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"
}) : "—";
const roleLabel = role => role==="superadmin"?"Super Admin":role==="admin"?"Admin":"Employee";

function ActionBadge({action}) {
  const meta = ACTION_META[action] || {label:action||"Unknown",tone:"open"};
  const Icon = action===ACTIONS.DELETE?Trash2:action===ACTIONS.DOWNLOAD?Download:ExternalLink;
  return <span className={"action-badge "+meta.tone}><Icon/>{meta.label}</span>;
}

function RecordOfAccess({refresh,onRefresh,notify}) {
  const [logs,setLogs]=useState([]);
  const [loading,setLoading]=useState(true);
  const [action,setAction]=useState("");
  const [account,setAccount]=useState("");
  const [query,setQuery]=useState("");
  const [from,setFrom]=useState("");
  const [to,setTo]=useState("");

  useEffect(()=>{
    let alive=true;
    setLoading(true);
    getAccessLog()
      .then(rows=>{ if(alive) setLogs(rows); })
      .catch(()=>{ if(alive) notify?.("Could not load access records.","error"); })
      .finally(()=>{ if(alive) setLoading(false); });
    return ()=>{ alive=false; };
  },[refresh]);

  // Accounts come from current users plus any account captured in older records,
  // so access by a since-deleted account can still be filtered and inspected.
  const accounts=useMemo(()=>{
    const map=new Map();
    getUsers().forEach(u=>map.set(u.email,{email:u.email,name:u.name,initials:u.initials,role:u.role}));
    logs.forEach(l=>{ if(l.email&&!map.has(l.email)) map.set(l.email,{email:l.email,name:l.name,initials:l.initials,role:l.role}); });
    return [...map.values()].sort((a,b)=>a.email.localeCompare(b.email));
  },[logs]);

  const filtered=useMemo(()=>{
    const x=query.trim().toLowerCase();
    return logs.filter(l=>{
      if(action && l.action!==action) return false;
      if(account && l.email!==account) return false;
      if(x && ![l.documentName,l.originalFilename,l.email,l.name].some(v=>(v||"").toLowerCase().includes(x))) return false;
      if(from && (l.timestamp||"").slice(0,10)<from) return false;
      if(to   && (l.timestamp||"").slice(0,10)>to)   return false;
      return true;
    });
  },[logs,action,account,query,from,to]);

  const counts=useMemo(()=>({
    total:logs.length,
    downloads:logs.filter(l=>l.action===ACTIONS.DOWNLOAD).length,
    opens:logs.filter(l=>l.action===ACTIONS.OPEN).length,
    deletes:logs.filter(l=>l.action===ACTIONS.DELETE).length,
  }),[logs]);

  const reset=()=>{ setAction("");setAccount("");setQuery("");setFrom("");setTo(""); };
  const hasFilters=!!(action||account||query||from||to);

  const exportCsv=()=>{
    const esc=v=>`"${String(v??"").replace(/"/g,'""')}"`;
    const rows=[
      ["When","Activity","Document","Original File","Account","Email","Role","Category"],
      ...filtered.map(l=>[
        fmtDateTime(l.timestamp), ACTION_META[l.action]?.label||l.action, l.documentName,
        l.originalFilename, l.name, l.email, roleLabel(l.role),
        ALL_SECTIONS.find(s=>s.id===l.categoryId)?.label||l.categoryId||""
      ])
    ];
    const blob=new Blob(["\uFEFF"+rows.map(r=>r.map(esc).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=url;a.download=`dms-access-records-${new Date().toISOString().slice(0,10)}.csv`;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    notify(`Exported ${filtered.length} record${filtered.length===1?"":"s"}.`);
  };

  return <>
    <PageHeading title="Record of Access" subtitle="A complete audit trail of who downloaded, opened or deleted each document">
      <button className="secondary" onClick={onRefresh}><RefreshCw/> Refresh</button>
      <button className="primary" onClick={exportCsv} disabled={!filtered.length}><Download/> Export CSV</button>
    </PageHeading>

    <div className="stats">
      <div className="stat"><div className="stat-icon"><History/></div><div><small>Total Activities</small><strong>{counts.total}</strong></div></div>
      <div className="stat"><div className="stat-icon"><Download/></div><div><small>Downloads</small><strong>{counts.downloads}</strong></div></div>
      <div className="stat"><div className="stat-icon"><ExternalLink/></div><div><small>Links Opened</small><strong>{counts.opens}</strong></div></div>
      <div className="stat"><div className="stat-icon"><Trash2/></div><div><small>Deletions</small><strong>{counts.deletes}</strong></div></div>
    </div>

    <section className="panel">
      <div className="panel-head">
        <div><h2>Access Log</h2><p>{filtered.length} of {logs.length} record{logs.length===1?"":"s"}{account?` · ${account}`:""}</p></div>
        <span className="audit-secure-note"><ShieldCheck/> Stored locally in this browser</span>
      </div>

      <div className="audit-filters">
        <div className="audit-search"><Search/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search document, account name or email..."/></div>
        <select value={action} onChange={e=>setAction(e.target.value)} title="Filter by activity">
          <option value="">All Activities</option>
          <option value={ACTIONS.DOWNLOAD}>Downloaded</option>
          <option value={ACTIONS.OPEN}>Opened Link</option>
          <option value={ACTIONS.DELETE}>Deleted</option>
        </select>
        <select value={account} onChange={e=>setAccount(e.target.value)} title="Filter by account email">
          <option value="">All Accounts</option>
          {accounts.map(u=><option key={u.email} value={u.email}>{u.email}{u.name?` · ${u.name}`:""}</option>)}
        </select>
        <div className="audit-dates"><CalendarDays/><input type="date" value={from} onChange={e=>setFrom(e.target.value)} title="From date"/><span>to</span><input type="date" value={to} onChange={e=>setTo(e.target.value)} title="To date"/></div>
        {hasFilters&&<button className="secondary" onClick={reset}>Clear filters</button>}
      </div>

      {loading
        ? <div className="empty"><div className="empty-icon"><History/></div><h3>Loading records…</h3></div>
        : logs.length===0
          ? <Empty title="No access records yet" text="Downloads, opened links and deletions will appear here as soon as they happen."/>
          : filtered.length===0
            ? <Empty title="No matching records" text="Try changing the activity, account, date range or search text." action={<button className="secondary" onClick={reset}>Clear filters</button>}/>
            : <div className="table-wrap"><table className="audit-table">
              <thead><tr><th>When</th><th>Activity</th><th>Document</th><th>Account</th><th>Email</th><th>Role</th><th>Category</th></tr></thead>
              <tbody>{filtered.map(l=><tr key={l.id}>
                <td><b className="audit-when">{fmtDateTime(l.timestamp)}</b><small>{(l.timestamp||"").slice(0,10)}</small></td>
                <td><ActionBadge action={l.action}/></td>
                <td><div className="audit-doc"><span className="file-icon">{iconFor({isLink:l.isLink,linkType:l.isLink?"link":"",originalFilename:l.originalFilename||l.documentName})}</span><div><b>{l.documentName}</b><small>{l.originalFilename||(l.isLink?"External link":"—")}</small></div></div></td>
                <td><div className="audit-account"><span className="mini-avatar">{l.initials||"?"}</span><div><b>{l.name}</b><small>{l.userId}</small></div></div></td>
                <td><span className="audit-email">{l.email}</span></td>
                <td><span className="role-pill">{roleLabel(l.role)}</span></td>
                <td><small>{ALL_SECTIONS.find(s=>s.id===l.categoryId)?.label||l.categoryId||"—"}</small></td>
              </tr>)}</tbody>
            </table></div>
      }
    </section>
  </>;
}

export default App;
