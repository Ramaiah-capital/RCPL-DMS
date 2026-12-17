import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Routes, Route, NavLink, Link, useNavigate, useLocation, useParams } from "react-router-dom";
import {
  LayoutDashboard, Search, Wallet, Building2, FileText, Folder, Settings as SettingsIcon,
  Upload, Plus, Menu, X, Download, Eye, EyeOff, Pencil, Move, Trash2, FolderPlus, ChevronLeft, ChevronRight,
  File, FileSpreadsheet, Image, RefreshCw, Database, HardDrive, Tag, CheckCircle2, AlertCircle,
  Moon, Sun, MoreHorizontal, MoreVertical, ArrowLeft, Save, UploadCloud, LogOut, Lock, Mail, ScrollText,
  Link2, ExternalLink, Users, History, CalendarDays, ShieldCheck, Share2
} from "lucide-react";
import { all, get, put, remove, clearStore, fetchRecentDocuments, fetchFolderDocuments, fetchDocumentsForSearch } from "./services/db";
import { initialize, categoryDefs } from "./utils/seed";
import { saveDocument, reprocessDocument, deleteDocument, loadDocumentBlob } from "./services/documentService";
import { exportBackup, importBackup } from "./services/backup";
import { checkAgreementExpiry } from "./services/agreementReminder";
import { logAccess, getAccessLog, ACTIONS, ACTION_META } from "./services/auditService";
import { searchDocuments, tokenize } from "./utils/search";
import {
  isSupabaseConfigured,
  signIn as supabaseSignIn,
  restoreSession,
  signOut as supabaseSignOut,
  sendPasswordResetLink,
  updatePassword,
  listEmployeeProfiles,
  createEmployeeAccount,
  updateEmployeeAccount,
  deleteEmployeeAccount,
} from "./services/auth";
import { supabase } from "./services/supabase";
const loadViewer = (name) => React.lazy(() => import("./components/DocumentViewer").then(m => ({ default: m[name] })));
const CustomPdfViewer = loadViewer("CustomPdfViewer");
const ExcelSheetViewer = loadViewer("ExcelSheetViewer");
const DocxPaperViewer = loadViewer("DocxPaperViewer");
const ImageViewer = loadViewer("ImageViewer");
const TextPaperViewer = loadViewer("TextPaperViewer");
const PptxSlideViewer = loadViewer("PptxSlideViewer");
const MediaViewer = loadViewer("MediaViewer");
const UnsupportedViewer = loadViewer("UnsupportedViewer");

const AUTH_KEY  = "dms-auth";
const USERS_KEY = "dms-users";

function askConfirm({ title = "Confirm Action", message, confirmText = "Confirm", cancelText = "Cancel", danger = false }) {
  if (!window.__dmsOpenDialog) return Promise.resolve(false);
  return window.__dmsOpenDialog({ type: "confirm", title, message, confirmText, cancelText, danger });
}
function showAlert({ title = "Notice", message, confirmText = "OK" }) {
  if (!window.__dmsOpenDialog) return Promise.resolve();
  return window.__dmsOpenDialog({ type: "alert", title, message, confirmText });
}

function DialogHost() {
  const [dialog, setDialog] = useState(null);
  useEffect(() => {
    window.__dmsOpenDialog = (opts) => new Promise(resolve => setDialog({ ...opts, resolve }));
    return () => { delete window.__dmsOpenDialog; };
  }, []);
  useEffect(() => {
    if (!dialog) return;
    const onKey = e => {
      if (e.key === "Escape") {
        dialog.resolve(false);
        setDialog(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog]);

  if (!dialog) return null;
  const finish = result => {
    const res = dialog.resolve;
    setDialog(null);
    res(result);
  };

  return createPortal(
    <div className="modal-backdrop" onClick={() => finish(false)}>
      <div className="modal small-modal dialog-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <div className="dialog-head-wrap">
            <span className={"dialog-badge " + (dialog.danger ? "danger-badge" : "")}><AlertCircle /></span>
            <div><b>{dialog.title}</b></div>
          </div>
          <button type="button" className="icon-btn" onClick={() => finish(false)}><X /></button>
        </div>
        <div className="modal-body">
          <p className="dialog-msg">{dialog.message}</p>
          <div className="modal-actions">
            {dialog.type === "confirm" && (
              <button type="button" className="secondary" onClick={() => finish(false)}>
                {dialog.cancelText || "Cancel"}
              </button>
            )}
            <button
              type="button"
              className={dialog.danger ? "danger" : "primary"}
              autoFocus
              onClick={() => finish(true)}
            >
              {dialog.confirmText || "OK"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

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
    const storedMap = new Map(stored.map(u=>[u.id, u]));
    const defaults = DEFAULT_USERS
      .map(u => storedMap.get(u.id) || u)
      .filter(u => !u.deleted);
    const defaultIds = new Set(DEFAULT_USERS.map(u=>u.id));
    const extra = stored.filter(u=>!defaultIds.has(u.id) && !u.deleted);
    return [...defaults, ...extra];
  } catch { return DEFAULT_USERS; }
}

function saveUsers(users) {
  const defaultMap = new Map(DEFAULT_USERS.map(u=>[u.id, u]));
  const presentIds = new Set(users.map(u=>u.id));
  const toSave = users.filter(u => {
    const def = defaultMap.get(u.id);
    if (!def) return true;
    return JSON.stringify(u) !== JSON.stringify(def);
  });
  for (const def of DEFAULT_USERS) {
    if (!presentIds.has(def.id)) {
      toSave.push({ id: def.id, deleted: true });
    }
  }
  localStorage.setItem(USERS_KEY, JSON.stringify(toSave));
}

function LoginPage({onLogin}) {
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [showPwd,setShowPwd]=useState(false);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);

  const submit=async e=>{
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (isSupabaseConfigured) {
        const user = await supabaseSignIn(email, password);
        localStorage.setItem(AUTH_KEY, JSON.stringify(user));
        onLogin(user);
      } else {
        // Local demo fallback (no backend configured)
        await new Promise(r => setTimeout(r, 400));
        const users = getUsers();
        const user = users.find(u=>u.email===email.trim().toLowerCase()&&u.password===password);
        if(user){
          localStorage.setItem(AUTH_KEY, JSON.stringify({id:user.id, email:user.email, role:user.role, permissions:user.permissions, initials:user.initials, name:user.name}));
          onLogin(user);
        } else {
          setError("Invalid email or password. Please try again.");
        }
      }
    } catch (err) {
      setError(err?.message || "Could not sign in. Please try again.");
    } finally {
      setBusy(false);
    }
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
            <div className="pwd-input-wrap">
              <input
                type={showPwd ? "text" : "password"}
                value={password}
                onChange={e=>setPassword(e.target.value)}
                placeholder="Enter your password"
                required
              />
              <button
                type="button"
                className="pwd-toggle"
                onClick={()=>setShowPwd(v=>!v)}
                aria-label={showPwd ? "Hide password" : "Show password"}
                title={showPwd ? "Hide password" : "Show password"}
              >
                {showPwd ? <EyeOff/> : <Eye/>}
              </button>
            </div>
          </label>
          {error && <div className="login-error"><AlertCircle/>{error}</div>}
          <button className="primary login-btn" disabled={busy}>
            {busy?"Signing in…":"Sign In"}
          </button>
          <div className="login-links">
            <Link to="/forgot-password" className="login-link">Forgot password?</Link>
          </div>
        </form>
        <div className="login-footer">
          <HardDrive/> {isSupabaseConfigured ? "Secure sign-in via Supabase" : "Local-first • No server • Browser only"}
        </div>
      </div>
    </div>
  );
}

function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <div className="login-logo"><Database/></div>
          <h1>Enterprise DMS</h1>
          <p>Document Management System</p>
        </div>
        <div className="login-form">
          <div className="auth-heading">{title}</div>
          {subtitle && <p className="auth-subtitle">{subtitle}</p>}
          {children}
        </div>
        <div className="login-footer">{footer}</div>
      </div>
    </div>
  );
}

function ForgotPasswordPage() {
  const [email,setEmail]=useState("");
  const [error,setError]=useState("");
  const [sent,setSent]=useState(false);
  const [busy,setBusy]=useState(false);

  const submit=async e=>{
    e.preventDefault();
    setBusy(true); setError("");
    try {
      if (!isSupabaseConfigured)
        throw new Error("Password reset is not configured. Ask your administrator to enable Supabase Auth.");
      await sendPasswordResetLink(email, `${window.location.origin}/reset-password`);
      setSent(true);
    } catch (err) {
      setError(err?.message || "Could not send the reset link.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your account email and we'll send you a password reset link."
      footer={<><Link to="/login" className="login-link">Back to sign in</Link></>}
    >
      {sent ? (
        <div className="login-success">
          <CheckCircle2/>
          <div>
            <b>Check your inbox</b>
            <p>If an account exists for <strong>{email}</strong>, a reset link is on its way. The link expires shortly — request a new one if needed.</p>
          </div>
        </div>
      ) : (
        <form className="login-form-inner" onSubmit={submit}>
          <label className="login-label">
            <Mail/> Email Address
            <input type="email" value={email} onChange={e=>setEmail(e.target.value)}
              placeholder="you@ramaiahcapital.com" required autoFocus />
          </label>
          {error && <div className="login-error"><AlertCircle/>{error}</div>}
          <button className="primary login-btn" disabled={busy}>
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

function PasswordInput({value, onChange, placeholder, required, autoFocus, minLength}) {
  const [show, setShow] = useState(false);
  return (
    <div className="pwd-input-wrap">
      <input
        type={show ? "text" : "password"}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        autoFocus={autoFocus}
        minLength={minLength}
      />
      <button
        type="button"
        className="pwd-toggle"
        onClick={()=>setShow(v=>!v)}
        aria-label={show ? "Hide password" : "Show password"}
        title={show ? "Hide password" : "Show password"}
      >
        {show ? <EyeOff/> : <Eye/>}
      </button>
    </div>
  );
}

function ResetPasswordPage({ onDone }) {
  const [password,setPassword]=useState("");
  const [confirm,setConfirm]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [done,setDone]=useState(false);

  const submit=async e=>{
    e.preventDefault();
    if (password !== confirm) { setError("Passwords do not match."); return; }
    if (password.length < 6) { setError("Use at least 6 characters."); return; }
    setBusy(true); setError("");
    try {
      await updatePassword(password);
      setDone(true);
      setTimeout(()=>onDone(), 1500);
    } catch (err) {
      setError(err?.message || "Could not update the password. The link may have expired — request a new one.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Set a new password for your DMS account."
      footer={<><Link to="/login" className="login-link">Back to sign in</Link></>}
    >
      {done ? (
        <div className="login-success">
          <CheckCircle2/>
          <div><b>Password updated</b><p>Redirecting you to sign in with your new password…</p></div>
        </div>
      ) : (
        <form className="login-form-inner" onSubmit={submit}>
          <label className="login-label">
            <Lock/> New Password
            <PasswordInput value={password} onChange={e=>setPassword(e.target.value)}
              placeholder="At least 6 characters" required autoFocus />
          </label>
          <label className="login-label">
            <Lock/> Confirm Password
            <PasswordInput value={confirm} onChange={e=>setConfirm(e.target.value)}
              placeholder="Re-enter new password" required />
          </label>
          {error && <div className="login-error"><AlertCircle/>{error}</div>}
          <button className="primary login-btn" disabled={busy}>
            {busy ? "Updating…" : "Update password"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

const nav = [
  {to:"/",           label:"Dashboard",      icon:LayoutDashboard, section:null},
  {to:"/search",     label:"Global Search",  icon:Search,          section:null},
  {to:"/shared",     label:"Shared Folders", icon:Share2,          section:null},
  {to:"/category/finance",    label:"Finance",         icon:Wallet,       section:"finance"},
  {to:"/category/agreement",  label:"Agreement",       icon:ScrollText,   section:"agreement"},
  {to:"/category/bank",       label:"Bank Details",    icon:Building2,    section:"bank"},
  {to:"/category/rbi",        label:"RBI Circulars",   icon:FileText,     section:"rbi"},
  {to:"/category/other",      label:"Other Documents", icon:Folder,       section:"other"},
  {to:"/category/suresh",     label:"Suresh Folders",  icon:Folder,       section:"suresh"},
  {to:"/settings",   label:"Settings",       icon:SettingsIcon,    section:"settings"},
];

function filterAccessibleDocs(docList, folders, perm) {
  if (perm?.isAdmin) return docList;
  const allowedSections = new Set(perm?.sections || []);
  const sharedFolderIds = new Set();
  folders.forEach(f => {
    if (Array.isArray(f.sharedWith) && f.sharedWith.includes(perm?.userId)) {
      getDescendantFolderIds(f.id, folders).forEach(id => sharedFolderIds.add(id));
    }
  });
  return docList.filter(d =>
    allowedSections.has(d.categoryId) ||
    (Array.isArray(d.sharedWith) && d.sharedWith.includes(perm?.userId)) ||
    sharedFolderIds.has(d.subfolderId || d.folderId)
  );
}

function App() {
  const [currentUser, setCurrentUser] = useState(()=>{
    try { return JSON.parse(localStorage.getItem(AUTH_KEY)||"null"); } catch { return null; }
  });

  const [docs,setDocs]=useState([]), [folders,setFolders]=useState([]), [cats,setCats]=useState([]), [tags,setTags]=useState([]);
  const [dark,setDark]=useState(localStorage.getItem("dms-theme")==="dark"), [mobile,setMobile]=useState(false), [collapsed,setCollapsed]=useState(false);
  const [toast,setToast]=useState(null), [refresh,setRefresh]=useState(0);

  const [recoveryMode, setRecoveryMode] = useState(() =>
    window.location.pathname === "/reset-password" ||
    window.location.hash.includes("type=recovery") ||
    window.location.search.includes("type=recovery")
  );
  const loggedIn = !!currentUser && !recoveryMode;
  const isSuperAdmin = currentUser?.role==="superadmin";
  const isAdmin = currentUser?.role==="admin" || isSuperAdmin;
  const perm = { ...(currentUser?.permissions || {}), isAdmin, userId: currentUser?.id };
  const navigate = useNavigate();
  const location = useLocation();
  const authPage = location.pathname === "/forgot-password" || location.pathname === "/reset-password" || recoveryMode;

  const accessibleDocs = useMemo(() => filterAccessibleDocs(docs, folders, perm), [docs, folders, isAdmin, perm.sections, perm.userId]);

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

  // Detect Supabase PASSWORD_RECOVERY event so reset links always open ResetPasswordPage
  useEffect(()=>{
    if (!isSupabaseConfigured || !supabase) return;
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
        localStorage.removeItem(AUTH_KEY);
        setCurrentUser(null);
        navigate("/reset-password", { replace: true });
      }
    });
    return () => sub?.subscription?.unsubscribe();
  },[navigate]);

  // Verify/restore Supabase Auth session (never keep a stale localStorage login without a Supabase session)
  useEffect(()=>{
    if (!isSupabaseConfigured || authPage) return;
    let active = true;
    restoreSession().then(u => {
      if (!active) return;
      if (u) {
        localStorage.setItem(AUTH_KEY, JSON.stringify(u));
        setCurrentUser(u);
      } else if (currentUser) {
        localStorage.removeItem(AUTH_KEY);
        setCurrentUser(null);
      }
    }).catch(()=>{});
    return ()=>{ active = false; };
  },[authPage]);

  const reminderChecked = React.useRef(false);
  const reload=()=>setRefresh(x=>x+1);
  useEffect(()=>{ if(loggedIn) initialize().then(changed => { if (changed) reload(); }) },[loggedIn]);
  useEffect(()=>{
    if(!loggedIn) return;
    Promise.all([fetchRecentDocuments(8),all("folders"),all("categories"),all("tags")])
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

  const logout=async()=>{
    const ok = await askConfirm({ title:"Log Out", message:"Are you sure you want to log out?", confirmText:"Log Out", cancelText:"Stay Signed In", danger:true });
    if(!ok) return;
    if (isSupabaseConfigured) { try { await supabaseSignOut(); } catch {} }
    localStorage.removeItem(AUTH_KEY);
    setCurrentUser(null);
    window.history.replaceState(null, "", "/login");
    window.history.pushState(null, "", "/login");
    navigate("/login", { replace: true });
  };

  useEffect(()=>{
    if(loggedIn || authPage) return;
    if(window.location.pathname!=="/login"){
      window.history.replaceState(null, "", "/login");
      navigate("/login", { replace: true });
    }
    window.history.pushState(null, "", "/login");
    const blockBack=()=>{
      window.history.pushState(null, "", "/login");
      navigate("/login", { replace: true });
    };
    window.addEventListener("popstate", blockBack);
    return ()=>window.removeEventListener("popstate", blockBack);
  },[loggedIn, navigate, authPage]);

  if(!loggedIn) {
    if (location.pathname === "/forgot-password") return <ForgotPasswordPage/>;
    if (location.pathname === "/reset-password" || recoveryMode) return (
      <ResetPasswordPage onDone={async ()=>{
        if (isSupabaseConfigured) { try { await supabaseSignOut(); } catch {} }
        localStorage.removeItem(AUTH_KEY);
        setCurrentUser(null);
        setRecoveryMode(false);
        navigate("/login", { replace: true });
      }}/>
    );
    return <LoginPage onLogin={u=>{
      const profile = {id:u.id,email:u.email,role:u.role,permissions:u.permissions,initials:u.initials,name:u.name};
      localStorage.setItem(AUTH_KEY, JSON.stringify(profile));
      setCurrentUser(profile);
      navigate("/", { replace: true });
    }}/>;
  }

  const toggleSidebar = () => {
    if (window.innerWidth <= 800) setMobile(v => !v);
    else setCollapsed(v => !v);
  };

  return <div className={"app"+(collapsed?" sidebar-collapsed":"")}>
    <Sidebar mobile={mobile} close={()=>setMobile(false)} user={currentUser} isSuperAdmin={isSuperAdmin} cats={cats} notify={notify}/>
    {mobile && <div className="scrim" onClick={()=>setMobile(false)}/>}
    <main className="main">
      <header className="header">
        <div className="header-left">
          <button type="button" className="icon-btn mobile-menu" title="Toggle sidebar" onClick={toggleSidebar}><Menu/></button>
          <div className="header-title"><span className="eyebrow">DOCUMENT MANAGEMENT</span><strong>Enterprise DMS</strong></div>
        </div>
        <div className="header-actions">
          {!isAdmin && <span className="role-badge">{[perm.canUpload&&"Upload",perm.canDownload&&"Download",perm.canPreview&&"Preview"].filter(Boolean).join(" · ")||"Read Only"}</span>}
          <button className="icon-btn" title="Toggle theme" onClick={()=>setDark(!dark)}>{dark?<Sun/>:<Moon/>}</button>
          <button className="icon-btn" title="Logout" onClick={logout}><LogOut/></button>
          <div className="avatar">{currentUser.initials}</div>
        </div>
      </header>
      <div className="page"><Routes>
        <Route path="/" element={<Dashboard docs={accessibleDocs} folders={folders} cats={cats} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/search" element={<SearchPage docs={accessibleDocs} folders={folders} cats={cats} tags={tags} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/shared" element={<SharedFoldersPage docs={accessibleDocs} folders={folders} cats={cats} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/category/:categoryId" element={<CategoryPage docs={accessibleDocs} folders={folders} cats={cats} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/folder/:folderId" element={<FolderPage docs={accessibleDocs} folders={folders} cats={cats} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/document/:id" element={<DocumentPage docs={accessibleDocs} folders={folders} cats={cats} onRefresh={reload} notify={notify} perm={perm}/>}/>
        <Route path="/settings" element={isAdmin?<Settings docs={docs} folders={folders} cats={cats} onRefresh={reload} notify={notify}/>:<AccessDenied/>}/>
        <Route path="/admin" element={isSuperAdmin?<AdminPanel cats={cats} notify={notify}/>:<AccessDenied/>}/>
        <Route path="/records" element={isSuperAdmin?<RecordOfAccess cats={cats} refresh={refresh} onRefresh={reload} notify={notify}/>:<AccessDenied/>}/>
      </Routes></div>
    </main>
    {toast && <div className={"toast "+toast.type}>{toast.type==="success"?<CheckCircle2/>:<AlertCircle/>}{toast.message}</div>}
    <DialogHost/>
  </div>
}

function AccessDenied(){return <div className="empty"><div className="empty-icon"><Lock/></div><h3>Access Denied</h3><p>You don't have permission to view this page.</p></div>}

const SECTION_ICONS = {
  finance: Wallet,
  agreement: ScrollText,
  bank: Building2,
  rbi: FileText,
  other: Folder,
  suresh: Folder,
};

function ChangePasswordModal({user, close, notify}) {
  const [currentPwd, setCurrentPwd] = useState("");
  const [newPwd,     setNewPwd]     = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [error,      setError]      = useState("");
  const [busy,       setBusy]       = useState(false);

  const submit = async e => {
    e.preventDefault();
    setError("");
    if (newPwd.length < 6) return setError("New password must be at least 6 characters.");
    if (newPwd !== confirmPwd) return setError("New passwords do not match.");
    if (!(await askConfirm({ title:"Change Password", message:"Update your account password?", confirmText:"Update Password" }))) return;

    setBusy(true);
    try {
      if (isSupabaseConfigured) {
        await supabaseSignIn(user.email, currentPwd);
        await updatePassword(newPwd);
      } else {
        const all = getUsers();
        const idx = all.findIndex(u => u.id === user.id || u.email === user.email);
        if (idx < 0 || all[idx].password !== currentPwd) {
          throw new Error("Current password is incorrect.");
        }
        all[idx] = { ...all[idx], password: newPwd };
        saveUsers(all);
      }
      notify?.("Password changed successfully.");
      close();
    } catch (err) {
      setError(err?.message || "Could not change password.");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop" onClick={close}>
      <div className="modal small-modal" onClick={e=>e.stopPropagation()}>
        <div className="modal-head">
          <div><b>Change Password</b><span>{user?.email}</span></div>
          <button type="button" className="icon-btn" onClick={close}><X/></button>
        </div>
        <form className="modal-body" onSubmit={submit}>
          {error && <div className="login-error" style={{marginBottom:12}}><AlertCircle/>{error}</div>}
          <div style={{display:"flex",flexDirection:"column",gap:12}}>
            <label>Current Password<PasswordInput value={currentPwd} onChange={e=>setCurrentPwd(e.target.value)} required autoFocus placeholder="Enter current password"/></label>
            <label>New Password<PasswordInput value={newPwd} onChange={e=>setNewPwd(e.target.value)} required minLength={6} placeholder="At least 6 characters"/></label>
            <label>Confirm New Password<PasswordInput value={confirmPwd} onChange={e=>setConfirmPwd(e.target.value)} required placeholder="Re-enter new password"/></label>
          </div>
          <div className="modal-actions">
            <button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
            <button className="primary" disabled={busy}><Lock/> {busy?"Updating…":"Update Password"}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

function Sidebar({mobile,close,user,isSuperAdmin,cats=[],notify}) {
  const [changePwdOpen, setChangePwdOpen] = useState(false);
  const isAdminRole = user?.role==="admin"||user?.role==="superadmin";
  const allCats = cats.length ? cats : categoryDefs;
  const defaultOrder = new Map(categoryDefs.map((c,i)=>[c.id,i]));
  const sortedCats = [...allCats].sort((a,b)=>{
    const ia = defaultOrder.has(a.id) ? defaultOrder.get(a.id) : 999;
    const ib = defaultOrder.has(b.id) ? defaultOrder.get(b.id) : 999;
    if(ia!==ib) return ia-ib;
    return (a.createdAt||"").localeCompare(b.createdAt||"");
  });
  const sections = isAdminRole ? sortedCats.map(c=>c.id) : (user?.permissions?.sections || []);
  const visibleNav = [
    ...nav.filter(n=>n.section===null),
    ...sortedCats.filter(c=>sections.includes(c.id)).map(c=>({
      to: `/category/${c.id}`,
      label: c.name,
      icon: SECTION_ICONS[c.id] || Folder,
      section: c.id,
    })),
    ...(isAdminRole ? nav.filter(n=>n.section==="settings") : []),
  ];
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

      {/* ── Bottom: Change Password & User card ── */}
      <div className="sidebar-bottom">
        <button type="button" className="sidebar-admin-link sidebar-pwd-btn" onClick={()=>setChangePwdOpen(true)}>
          <Lock/><span>Change Password</span>
        </button>
        <div className="sidebar-user">
          <div className="sidebar-avatar">{user?.initials||"U"}</div>
          <div className="sidebar-user-info">
            <b>{user?.name||"User"}</b>
            <small>{user?.role==="superadmin"?"Super Admin":user?.role==="admin"?"Admin":"Employee"}</small>
          </div>
        </div>
      </div>
      {changePwdOpen && <ChangePasswordModal user={user} close={()=>setChangePwdOpen(false)} notify={notify}/>}
    </aside>
  );
}

const fmtSize=n=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(1)} MB`;
const fmtDate=d=>d?new Date(d).toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"}):"—";
function Dashboard({docs,folders,cats,onRefresh,notify,perm}) {
 const count=id=>docs.filter(d=>d.categoryId===id).length;
 const sharedFolders=useMemo(()=>folders.filter(f=>Array.isArray(f.sharedWith)&&f.sharedWith.includes(perm.userId)),[folders,perm.userId]);
 return <><PageHeading title="Dashboard" subtitle="Overview of your locally stored organizational documents">{perm.canUpload&&<UploadButton onDone={onRefresh} notify={notify}/>}</PageHeading>
 <div className="stats">{[["Total Documents",docs.length,FileText],["Finance Documents",count("finance"),Wallet],["Bank Documents",count("bank"),Building2],["RBI Circulars",count("rbi"),FileText],["Other Documents",count("other"),Folder],["Suresh Folders",count("suresh"),Folder],["Agreements",count("agreement"),ScrollText],["Total Folders",folders.length,Folder]].map(([l,v,I])=><div className="stat" key={l}><div className="stat-icon"><I/></div><div><small>{l}</small><strong>{v}</strong></div></div>)}</div>
 {sharedFolders.length>0&&<><h2 className="section-title">Shared With Me</h2><FolderGrid folders={sharedFolders} allFolders={folders} docs={docs} onDone={onRefresh} notify={notify} perm={perm}/></>}
 <section className="panel"><div className="panel-head"><div><h2>Recent Documents</h2><p>Latest files added to this workspace</p></div><NavLink to="/search" className="text-link">View all <ChevronRight/></NavLink></div>
 {docs.length?<DocumentTable docs={[...docs].sort((a,b)=>b.uploadedAt.localeCompare(a.uploadedAt)).slice(0,8)} folders={folders} cats={cats} onRefresh={onRefresh} notify={notify} perm={perm}/>:<Empty title="No Documents" text="No documents have been uploaded yet." action={perm.canUpload&&<UploadButton compact onDone={onRefresh} notify={notify}/>}/>}</section>
 <StorageCard docs={docs}/>
 </> }

function SharedFoldersPage({docs,folders,cats,onRefresh,notify,perm}) {
  const [q,setQ]=useState("");
  const [category,setCategory]=useState("");
  const [kind,setKind]=useState("all");
  const dq=useDeferredValue(q);

  const sharedFolders=useMemo(()=>{
    const base = perm.isAdmin
      ? folders.filter(f=>Array.isArray(f.sharedWith)&&f.sharedWith.length>0)
      : folders.filter(f=>Array.isArray(f.sharedWith)&&f.sharedWith.includes(perm.userId));
    const x=dq.trim().toLowerCase();
    return base.filter(f=>(!category||f.categoryId===category)&&(!x||(f.name||"").toLowerCase().includes(x)||(f.description||"").toLowerCase().includes(x)));
  },[folders,perm.isAdmin,perm.userId,category,dq]);

  const sharedDocs=useMemo(()=>{
    const base = perm.isAdmin
      ? docs.filter(d=>Array.isArray(d.sharedWith)&&d.sharedWith.length>0)
      : docs.filter(d=>Array.isArray(d.sharedWith)&&d.sharedWith.includes(perm.userId));
    const byCat = base.filter(d=>!category||d.categoryId===category);
    return searchDocuments(byCat, dq, folders);
  },[docs,folders,perm.isAdmin,perm.userId,category,dq]);

  const showFolders = kind!=="files";
  const showFiles   = kind!=="folders";
  const hasFilters  = !!(q||category||kind!=="all");
  const reset = ()=>{ setQ(""); setCategory(""); setKind("all"); };
  const visibleFolders = showFolders ? sharedFolders : [];
  const visibleDocs    = showFiles ? sharedDocs : [];

  return <><PageHeading title="Shared Folders" subtitle={perm.isAdmin?"Folders and files you have shared with users":"Folders and files shared with you"}/>
    <div className="search-hero"><Search/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search shared folders and files..." /></div>
    <div className="filters">
      <select value={kind} onChange={e=>setKind(e.target.value)}>
        <option value="all">All Shared Items</option>
        <option value="folders">Folders Only</option>
        <option value="files">Files Only</option>
      </select>
      <select value={category} onChange={e=>setCategory(e.target.value)}>
        <option value="">All Categories</option>
        {cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {hasFilters&&<button className="secondary" onClick={reset}>Clear filters</button>}
      <span className="result-count">{visibleFolders.length} folder{visibleFolders.length===1?"":"s"} · {visibleDocs.length} file{visibleDocs.length===1?"":"s"}</span>
    </div>
    {visibleFolders.length>0&&<><h2 className="section-title">Shared Folders</h2><FolderGrid folders={visibleFolders} allFolders={folders} docs={docs} onDone={onRefresh} notify={notify} perm={perm}/></>}
    {visibleDocs.length>0&&<><h2 className="section-title">Shared Files</h2><section className="panel"><DocumentTable docs={visibleDocs} folders={folders} cats={cats} query={q} onRefresh={onRefresh} notify={notify} perm={perm}/></section></>}
    {visibleFolders.length===0&&visibleDocs.length===0&&<Empty title={hasFilters?"No matching shared items":"No Shared Folders or Files"} text={hasFilters?"Try adjusting your search or filters.":(perm.isAdmin?"Right-click any folder or file and choose Share to grant access to a user.":"No folders or files have been shared with you yet.")} action={hasFilters&&<button className="secondary" onClick={reset}>Clear filters</button>}/>}
  </>;
}

function StorageCard({docs}) { const bytes=docs.reduce((a,d)=>a+(d.fileSize||0),0); return <div className="storage-card"><div className="storage-icon"><HardDrive/></div><div className="storage-copy"><b>Estimated storage used</b><span>{fmtSize(bytes)} across {docs.length} file{docs.length===1?"":"s"}</span></div><div className="storage-track"><i style={{width:Math.min(100,bytes/(1024*1024*1024)*100)+"%"}}/></div></div> }

function PageHeading({title,subtitle,children}) {return <div className="page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div>{children&&<div className="heading-actions">{children}</div>}</div>}

function CategoryPage({docs,folders,cats,onRefresh,notify,perm}) {
  const {categoryId}=useParams();
  const [q,setQ]=useState("");
  const [remoteDocs,setRemoteDocs]=useState([]);
  const [searching,setSearching]=useState(false);
  const dq=useDeferredValue(q);
  const cat=cats.find(c=>c.id===categoryId)||categoryDefs.find(c=>c.id===categoryId);
  const fs=folders.filter(f=>f.categoryId===categoryId&&(!f.parentFolderId||(Array.isArray(f.sharedWith)&&f.sharedWith.includes(perm.userId))));
  const showDocuments = q.trim().length > 0;

  useEffect(()=>{
    if(!showDocuments){ setRemoteDocs([]); setSearching(false); return; }
    let cancelled=false;
    setSearching(true);
    const timer=setTimeout(()=>{
      fetchDocumentsForSearch({ categoryId })
        .then(list=>{ if(!cancelled) setRemoteDocs(filterAccessibleDocs(list, folders, perm)); })
        .catch(()=>notify?.("Failed to search documents.","error"))
        .finally(()=>{ if(!cancelled) setSearching(false); });
    }, 350);
    return ()=>{ cancelled=true; clearTimeout(timer); };
  },[showDocuments, categoryId, docs, folders, perm.isAdmin, perm.userId]);

  const cd=useMemo(()=>{
    if(!showDocuments) return [];
    return searchDocuments(remoteDocs, dq, folders);
  },[remoteDocs,folders,dq,showDocuments]);
  
  return <><PageHeading title={cat?.name||"Category"} subtitle={cat?.description||"Manage organizational documents"}>
    {perm.canUpload&&categoryId==="agreement"&&<UploadButton categoryId={categoryId} asDocument onDone={onRefresh} notify={notify}/>}
    {perm.canUpload&&<UploadButton categoryId={categoryId} onDone={onRefresh} notify={notify}/>}
    {perm.canEdit&&<CreateFolder categoryId={categoryId} onDone={onRefresh} notify={notify}/>}
  </PageHeading>
 <div className="section-search"><Search/><input placeholder={`Search ${cat?.name||"documents"}...`} value={q} onChange={e=>setQ(e.target.value)}/><NavLink to="/search" className="filter-link">Advanced search</NavLink></div>
 <FolderGrid folders={fs} allFolders={folders} docs={docs} onDone={onRefresh} notify={notify} perm={perm}/>
 {showDocuments && <section className="panel"><div className="panel-head"><div><h2>Documents</h2><p>{searching?"Searching…":`${cd.length} document${cd.length!==1?"s":""} found`}</p></div></div>{searching?<div className="empty"><RefreshCw className="spin"/><h3>Searching documents…</h3></div>:cd.length?<DocumentTable docs={cd} folders={folders} cats={cats} query={q} onRefresh={onRefresh} notify={notify} perm={perm}/>:<Empty title="No documents match your search" text="Try a different search term."/>}</section>}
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
    if(!(await askConfirm({ title:"Confirm Rename", message:`Save new name "${next}"?`, confirmText:"Save" }))) return;
    setBusy(true);
    try{ await onSave(next); close(); }finally{ setBusy(false); }
  };
  return createPortal(<div className="modal-backdrop" onClick={close}><div className="modal small-modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><b>{title}</b></div><button type="button" className="icon-btn" onClick={close}><X/></button></div><form className="modal-body" onSubmit={submit}><label>Name<input value={val} onChange={e=>setVal(e.target.value)} required autoFocus/></label><div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={busy}><Save/> {busy?"Saving…":"Save"}</button></div></form></div></div>, document.body);
}

function getEffectiveItemPerms(item, perm, folders = [], isFolder = false) {
  if (perm?.isAdmin) {
    return { canView: true, canEdit: true, canDownload: true, canShare: true, canDelete: true, hasExplicitShare: false };
  }
  const uid = perm?.userId;
  let grant = uid && item?.sharePermissions?.[uid];
  if (!grant && uid && Array.isArray(item?.sharedWith) && item.sharedWith.includes(uid)) {
    grant = { canView: true, canEdit: false, canDownload: false };
  }
  if (!grant && !isFolder && uid) {
    let currId = item?.subfolderId || item?.folderId;
    const seen = new Set();
    while (currId && !seen.has(currId)) {
      seen.add(currId);
      const f = folders.find(x => x.id === currId);
      if (!f) break;
      if (f.sharePermissions?.[uid]) { grant = f.sharePermissions[uid]; break; }
      if (Array.isArray(f.sharedWith) && f.sharedWith.includes(uid)) {
        grant = { canView: true, canEdit: false, canDownload: false };
        break;
      }
      currId = f.parentFolderId;
    }
  }
  if (grant) {
    const canView = !!grant.canView;
    const canEdit = !!grant.canEdit;
    const canDownload = !!grant.canDownload;
    const canShare = grant.canShare !== undefined ? !!grant.canShare : (canEdit || canDownload);
    return { canView, canEdit, canDownload, canShare, canDelete: false, hasExplicitShare: true };
  }
  const canView = !!perm?.canPreview;
  const canEdit = !!perm?.canEdit;
  const canDownload = !!perm?.canDownload;
  const canShare = perm?.canShare !== undefined ? !!perm.canShare : (canEdit || canDownload);
  return { canView, canEdit, canDownload, canShare, canDelete: false, hasExplicitShare: false };
}

function ShareModal({item,itemType="folder",folders=[],perm={},close,onDone,notify}) {
  const allUsers = useMemo(()=>getUsers().filter(u=>u.id!==perm.userId),[perm.userId]);
  const eff = getEffectiveItemPerms(item, perm, folders, itemType==="folder");
  const allowedGrants = perm.isAdmin
    ? { canView: true, canEdit: true, canDownload: true, canShare: true }
    : { canView: eff.canView, canEdit: eff.canEdit, canDownload: eff.canDownload, canShare: eff.canShare };

  const [grants,setGrants] = useState(()=>{
    const init = {};
    const existing = item.sharePermissions || {};
    (item.sharedWith || []).forEach(uid=>{
      if(uid===perm.userId) return;
      const g = existing[uid] || { canView: true, canEdit: false, canDownload: false, canShare: false };
      init[uid] = {
        canView: !!g.canView && allowedGrants.canView,
        canEdit: !!g.canEdit && allowedGrants.canEdit,
        canDownload: !!g.canDownload && allowedGrants.canDownload,
        canShare: !!g.canShare && allowedGrants.canShare,
      };
    });
    return init;
  });
  const [busy,setBusy] = useState(false);

  const toggleUser = id => {
    setGrants(prev=>{
      const next = {...prev};
      if(next[id]) delete next[id];
      else next[id] = { canView: allowedGrants.canView, canEdit: false, canDownload: false, canShare: false };
      return next;
    });
  };

  const togglePerm = (id, key) => {
    if(!allowedGrants[key]) return;
    setGrants(prev=>({
      ...prev,
      [id]: { ...(prev[id]||{}), [key]: !prev[id]?.[key] }
    }));
  };

  const submit = async e => {
    e.preventDefault();
    const selectedIds = Object.keys(grants);
    for(const uid of selectedIds){
      const g = grants[uid];
      if(!g.canView && !g.canEdit && !g.canDownload){
        notify("Please tick at least one permission (View, Edit, or Download) for each selected person.","error");
        return;
      }
    }
    const label = itemType==="folder" ? item.name : (item.documentName || item.originalFilename || "this document");
    if(!(await askConfirm({ title:"Save Sharing Settings", message:`Save sharing permissions for "${label}"?`, confirmText:"Save Sharing" }))) return;
    setBusy(true);
    try {
      const mergedPerms = perm.isAdmin ? {} : { ...(item.sharePermissions || {}) };
      if(!perm.isAdmin){
        allUsers.forEach(u=>{ if(!grants[u.id]) delete mergedPerms[u.id]; });
      }
      selectedIds.forEach(uid=>{ mergedPerms[uid] = grants[uid]; });
      const sharedWith = perm.isAdmin
        ? selectedIds
        : Array.from(new Set([...(item.sharedWith||[]).filter(id=>id===perm.userId), ...selectedIds]));

      const updated = { ...item, sharedWith, sharePermissions: mergedPerms };
      await put(itemType==="folder" ? "folders" : "documents", updated);

      const summaryParts = selectedIds.map(uid=>{
        const u = allUsers.find(x=>x.id===uid);
        const g = grants[uid];
        const permsList = [g.canView&&"View", g.canEdit&&"Edit", g.canDownload&&"Download", g.canShare&&"Share"].filter(Boolean).join(", ");
        return `${u?.name||u?.email||uid} (${permsList})`;
      });
      const sharedWithSummary = summaryParts.length ? summaryParts.join("; ") : "Removed all shares";
      await logAccess(ACTIONS.SHARE, {
        id: item.id,
        documentName: itemType==="folder" ? item.name : (item.documentName || item.originalFilename || item.linkUrl),
        originalFilename: itemType==="folder" ? "Folder" : (item.originalFilename || ""),
        categoryId: item.categoryId,
        folderId: itemType==="folder" ? item.id : item.folderId,
        isLink: !!item.isLink,
      }, { itemType, sharedWithSummary });

      onDone();
      notify(`${itemType==="folder"?"Folder":"Document"} sharing updated.`);
      close();
    } finally { setBusy(false); }
  };

  const itemName = itemType==="folder" ? item.name : (item.documentName || item.originalFilename || "Document");

  return createPortal(<div className="modal-backdrop" onClick={close}><div className="modal small-modal share-modal" onClick={e=>e.stopPropagation()}>
    <div className="modal-head"><div><b>Share {itemType==="folder"?"Folder":"File"}</b><span>Choose people and permissions for "{itemName}"</span></div><button type="button" className="icon-btn" onClick={close}><X/></button></div>
    <form className="modal-body" onSubmit={submit}>
      {allUsers.length===0
        ? <p className="share-empty">No other user accounts found. Create an account in Admin → Accounts first.</p>
        : <div className="share-list">
            {allUsers.map(u=>{
              const checked = !!grants[u.id];
              const g = grants[u.id] || {};
              return <div key={u.id} className={"share-user-card "+(checked?"active":"")}>
                <label className="share-user-row">
                  <input type="checkbox" checked={checked} onChange={()=>toggleUser(u.id)}/>
                  <div className="share-user-info">
                    <b>{u.name}</b>
                    <span>{u.email}</span>
                  </div>
                </label>
                {checked&&<div className="share-perms">
                  {[["canView","View"],["canEdit","Edit"],["canDownload","Download"],["canShare","Can Share"]].map(([k,lbl])=>(
                    <label key={k} className={"share-perm-chip "+(!allowedGrants[k]?"disabled":"")}>
                      <input type="checkbox" checked={!!g[k]} disabled={!allowedGrants[k]} onChange={()=>togglePerm(u.id,k)}/>
                      <span>{lbl}</span>
                    </label>
                  ))}
                </div>}
              </div>;
            })}
          </div>
      }
      <div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={busy}><Share2/> {busy?"Saving…":"Save Sharing"}</button></div>
    </form>
  </div></div>, document.body);
}

function FolderGrid({folders,allFolders,docs,onDone,notify,perm={}}) {
  const folderList = allFolders || folders;
  const [menu,setMenu] = useState(null);
  const [renaming,setRenaming] = useState(null);
  const [sharing,setSharing] = useState(null);
  const [deletingId,setDeletingId] = useState(null);

  const deleteFolderTree = async f => {
    const ok = await askConfirm({ title:"Delete Folder", message:`Delete folder "${f.name}" and all subfolders/documents inside it?`, confirmText:"Delete", danger:true });
    if(!ok) return;
    setDeletingId(f.id);
    try {
      const ids = getDescendantFolderIds(f.id, folderList);
      const toDeleteDocs = docs.filter(d => ids.has(d.subfolderId || d.folderId));
      for(const d of toDeleteDocs) await deleteDocument(d.id);
      for(const fid of ids) await remove("folders", fid);
      await new Promise(r => setTimeout(r, 260));
      onDone();
      notify("Folder deleted.");
    } finally { setDeletingId(null); }
  };

  if(!folders.length) return null;
  const menuEff = menu ? getEffectiveItemPerms(menu.folder, perm, folderList, true) : null;
  const menuItems = menu ? [
    ...((perm.isAdmin || menuEff.canEdit || !menuEff.hasExplicitShare) ? [{label:"Rename", icon:<Pencil/>, onClick:()=>setRenaming(menu.folder)}] : []),
    ...(menuEff.canShare ? [{label:"Share", icon:<Share2/>, onClick:()=>setSharing(menu.folder)}] : []),
    ...(perm.isAdmin ? [{label:"Delete", icon:<Trash2/>, danger:true, onClick:()=>deleteFolderTree(menu.folder)}] : [])
  ] : [];

  return <>
    <div className="folder-grid">{folders.map(f=>{
      const count=countFolderDocs(f.id,folderList,docs);
      const isDel = deletingId === f.id;
      return <NavLink
        className={"folder-card"+(isDel?" card-deleting":"")}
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
        >{isDel ? <RefreshCw className="spin"/> : <MoreVertical/>}</button>
        <div className="folder-art"><Folder/></div>
        <div><b>{f.name}</b><span>{isDel ? "Deleting…" : `${count} document${count===1?"":"s"}`}</span></div>
        <ChevronRight/>
      </NavLink>;
    })}</div>
    <ContextMenu menu={menu} close={()=>setMenu(null)} items={menuItems}/>
    {renaming && <RenameModal title="Rename Folder" initialValue={renaming.name} close={()=>setRenaming(null)} onSave={async name=>{await put("folders",{...renaming,name});onDone();notify("Folder renamed.")}}/>}
    {sharing && <ShareModal item={sharing} itemType="folder" folders={folderList} perm={perm} close={()=>setSharing(null)} onDone={onDone} notify={notify}/>}
  </>;
}

function FolderPage({docs,folders,cats,onRefresh,notify,perm}) {
  const {folderId}=useParams();
  const [q,setQ]=useState("");
  const [folderDocs,setFolderDocs]=useState([]);
  const [loading,setLoading]=useState(true);
  const dq=useDeferredValue(q);
  const folder=folders.find(f=>f.id===folderId);
  const subs=folders.filter(f=>f.parentFolderId===folderId);
  useEffect(()=>{
    let cancelled=false;
    setLoading(true);
    fetchFolderDocuments(folderId)
      .then(list=>{ if(!cancelled) setFolderDocs(filterAccessibleDocs(list, folders, perm)); })
      .catch(()=>notify?.("Failed to load folder documents.","error"))
      .finally(()=>{ if(!cancelled) setLoading(false); });
    return ()=>{ cancelled=true; };
  },[folderId, docs, folders, perm.isAdmin, perm.userId]);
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
    const inFolder=folderDocs.filter(d=>(d.subfolderId||d.folderId)===folderId);
    return searchDocuments(inFolder, dq, folders);
  },[folderDocs,folders,folderId,dq]);
  if(!folder)return <Empty title="Folder not found" text="This folder does not exist."/>;
  return <><PageHeading title={folder.name} subtitle={folder.description||"Folder contents"}>
    {perm.canUpload&&folder.categoryId==="agreement"&&<UploadButton categoryId={folder.categoryId} folderId={folderId} asDocument onDone={onRefresh} notify={notify}/>}
    {perm.canUpload&&<UploadButton categoryId={folder.categoryId} folderId={folderId} onDone={onRefresh} notify={notify}/>}
    {perm.canEdit&&<CreateSubfolder parentId={folderId} categoryId={folder.categoryId} onDone={onRefresh} notify={notify}/>}
  </PageHeading>
 <div className="breadcrumbs"><NavLink to={"/category/"+folder.categoryId}>Home</NavLink>{folderTrail.map((f,i)=><React.Fragment key={f.id}><ChevronRight/>{i<folderTrail.length-1?<NavLink to={"/folder/"+f.id}>{f.name}</NavLink>:<span>{f.name}</span>}</React.Fragment>)}</div>
 {subs.length>0&&<><h2 className="section-title">Subfolders</h2><FolderGrid folders={subs} allFolders={folders} docs={docs} onDone={onRefresh} notify={notify} perm={perm}/></>}
 <div className="section-search"><Search/><input placeholder={`Search ${folder.name}...`} value={q} onChange={e=>setQ(e.target.value)}/><NavLink to="/search" className="filter-link">Advanced search</NavLink></div>
 <section className="panel"><div className="panel-head"><div><h2>Documents</h2><p>{loading?"Loading…":`${cd.length} document${cd.length!==1?"s":""}`}</p></div></div>{loading?<div className="empty"><RefreshCw className="spin"/><h3>Loading documents…</h3></div>:cd.length?<DocumentTable docs={cd} folders={folders} cats={cats} query={q} onRefresh={onRefresh} notify={notify} perm={perm}/>:<Empty title={q?"No documents match your search.":"Folder is empty"} text={q?"Try a different search term.":"Upload a document to this folder."} action={!q&&perm.canUpload&&<>{folder.categoryId==="agreement"&&<UploadButton compact asDocument categoryId={folder.categoryId} folderId={folderId} onDone={onRefresh} notify={notify}/>}<UploadButton compact categoryId={folder.categoryId} folderId={folderId} onDone={onRefresh} notify={notify}/></>}/>}</section></> }

function SearchPage({docs,folders,cats,onRefresh,notify,perm}) {
  const [q,setQ]=useState(""),[category,setCategory]=useState(""),[type,setType]=useState(""),[status,setStatus]=useState("");
  const [remoteDocs,setRemoteDocs]=useState([]);
  const [searching,setSearching]=useState(false);
  const dq=useDeferredValue(q);
  const hasQuery=Boolean(q.trim()||category||type||status);

  useEffect(()=>{
    if(!hasQuery){ setRemoteDocs([]); setSearching(false); return; }
    let cancelled=false;
    setSearching(true);
    const timer=setTimeout(()=>{
      fetchDocumentsForSearch({ categoryId: category })
        .then(list=>{ if(!cancelled) setRemoteDocs(filterAccessibleDocs(list, folders, perm)); })
        .catch(()=>notify?.("Failed to search documents.","error"))
        .finally(()=>{ if(!cancelled) setSearching(false); });
    }, 350);
    return ()=>{ cancelled=true; clearTimeout(timer); };
  },[hasQuery, category, q, type, status, docs, folders, perm.isAdmin, perm.userId]);

  const results=useMemo(()=>{
    const x=dq.trim();
    if(!x&&!category&&!type&&!status) return [...docs].sort((a,b)=>(b.uploadedAt||"").localeCompare(a.uploadedAt||"")).slice(0,2);
    const filtered=remoteDocs.filter(d=>(!category||d.categoryId===category)&&(!type||d.fileType?.toLowerCase().includes(type.toLowerCase()))&&(!status||d.processingStatus===status));
    return searchDocuments(filtered, x, folders);
  },[docs,remoteDocs,folders,dq,category,type,status]);

  return <><PageHeading title="Global Search" subtitle="Search filename, extracted text, tags and metadata across every category">{perm.canUpload&&<UploadButton onDone={onRefresh} notify={notify}/>}</PageHeading>
 <div className="search-hero"><Search/><input autoFocus value={q} onChange={e=>setQ(e.target.value)} placeholder="Search documents, text, tags, circular numbers..." /></div>
 <div className="filters"><select value={category} onChange={e=>setCategory(e.target.value)}><option value="">All Categories</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><select value={type} onChange={e=>setType(e.target.value)}><option value="">All File Types</option>{["pdf","docx","xlsx","xls","pptx","ppt","csv","txt","jpg","jpeg","png","link"].map(x=><option key={x}>{x}</option>)}</select><select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All Statuses</option><option>Completed ✓</option><option>Linked</option><option>Text Extraction Failed</option></select><span className="result-count">{searching?"Searching…":`${results.length} result${results.length!==1?"s":""}`}</span></div>
 <section className="panel">{searching?<div className="empty"><RefreshCw className="spin"/><h3>Searching documents…</h3></div>:<DocumentTable docs={results} folders={folders} cats={cats} query={q} onRefresh={onRefresh} notify={notify} perm={perm}/>}</section></> }

function getPageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [1];
  if (current > 3) pages.push("...");
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let i = start; i <= end; i++) pages.push(i);
  if (current < total - 2) pages.push("...");
  pages.push(total);
  return pages;
}

function DocumentTable({docs,folders,cats,query="",onRefresh,notify,perm={}}) {
  const folderName=id=>folders.find(f=>f.id===id)?.name||"—";
  const [menu,setMenu]=useState(null);
  const [renaming,setRenaming]=useState(null);
  const [sharing,setSharing]=useState(null);
  const [deletingId,setDeletingId]=useState(null);
  const [page,setPage]=useState(1);
  const [pageSize,setPageSize]=useState(10);

  const sortedDocs = useMemo(() => {
    if ((query || "").trim()) return docs;
    return [...docs].sort((a, b) => (b.uploadedAt || "").localeCompare(a.uploadedAt || ""));
  }, [docs, query]);

  const totalPages = Math.max(1, Math.ceil(sortedDocs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  useEffect(() => { setPage(1); }, [query, pageSize, docs.length]);

  const pagedDocs = useMemo(
    () => sortedDocs.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sortedDocs, safePage, pageSize]
  );

  const deleteDoc = async d => {
    const ok = await askConfirm({ title:"Delete Document", message:`Are you sure you want to delete "${d.documentName||d.originalFilename||"this document"}"?`, confirmText:"Delete", danger:true });
    if(!ok) return;
    setDeletingId(d.id);
    try {
      await logAccess(ACTIONS.DELETE, d);
      await deleteDocument(d.id);
      await new Promise(r => setTimeout(r, 260));
      onRefresh();
      notify("Document deleted.");
    } finally { setDeletingId(null); }
  };

  const menuEff = menu ? getEffectiveItemPerms(menu.doc, perm, folders, false) : null;
  const menuItems = menu ? [
    ...((perm.isAdmin || menuEff.canEdit || !menuEff.hasExplicitShare) ? [{label:"Rename", icon:<Pencil/>, onClick:()=>setRenaming(menu.doc)}] : []),
    ...(menuEff.canShare ? [{label:"Share", icon:<Share2/>, onClick:()=>setSharing(menu.doc)}] : []),
    ...(perm.isAdmin ? [{label:"Delete", icon:<Trash2/>, danger:true, onClick:()=>deleteDoc(menu.doc)}] : [])
  ] : [];

  const startIdx = sortedDocs.length ? (safePage - 1) * pageSize + 1 : 0;
  const endIdx = Math.min(sortedDocs.length, safePage * pageSize);
  const showPagination = sortedDocs.length > 10 || totalPages > 1;

  return <div className="table-wrap"><table><thead><tr><th>Document</th><th>Category</th><th>Folder</th><th>Document Date</th><th>Type</th><th>Tags</th><th>Status</th><th></th></tr></thead><tbody>{pagedDocs.map(d=>{const dp=getEffectiveItemPerms(d,perm,folders,false);const isDel=deletingId===d.id;return <tr key={d.id} className={isDel?"row-deleting":""} data-context-item="doc" onContextMenu={e=>{e.preventDefault();e.stopPropagation();setMenu({doc:d,x:e.clientX,y:e.clientY})}}><td><div className="doc-name"><span className="file-icon">{iconFor(d)}</span><div><NavLink to={"/document/"+d.id}>{highlight(d.documentName||d.originalFilename||d.linkUrl,query)}</NavLink><small>{isDel?"Deleting…":(d.isLink?(d.linkType==="drive"?"Drive Link":"External Link"):fmtSize(d.fileSize))+" • Added "+fmtDate(d.uploadedAt)}</small></div></div></td><td>{cats.find(c=>c.id===d.categoryId)?.name||d.categoryId}</td><td>{folderName(d.subfolderId||d.folderId)}</td><td>{fmtDate(d.documentDate)}</td><td><span className="type">{extOf(d)}</span></td><td><div className="tag-row">{(d.tags||[]).slice(0,3).map(t=><span className="tag" key={t}><Tag/>{t}</span>)}</div></td><td><span className={"status "+(isDel?"warn":(d.processingStatus==="Completed ✓"||d.processingStatus==="Linked"?"done":"warn"))}>{isDel?"Deleting…":d.processingStatus}</span></td><td><div className="row-actions">{isDel?<span className="row-del-spin"><RefreshCw className="spin"/></span>:<>{dp.canView&&<NavLink title="View" to={"/document/"+d.id}><Eye/></NavLink>}{d.isLink?dp.canView&&<button title="Open Link" onClick={()=>openLink(d)}><ExternalLink/></button>:dp.canDownload&&<button title="Download" onClick={()=>downloadDoc(d,notify)}><Download/></button>}<button type="button" title="Options" data-context-item="doc" onClick={e=>{e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();setMenu({doc:d,x:r.right-160,y:r.bottom+4})}}><MoreVertical/></button></>}</div></td></tr>})}</tbody></table>{!sortedDocs.length&&<Empty title="No documents found" text="No documents match your current search or filters."/>}{showPagination&&<div className="pagination-bar"><div className="pagination-info"><span>Showing <b>{startIdx}–{endIdx}</b> of <b>{sortedDocs.length}</b></span><label className="page-size-wrap">Show<select className="page-size-select" value={pageSize} onChange={e=>setPageSize(Number(e.target.value))}>{[10,20,50,100].map(n=><option key={n} value={n}>{n}</option>)}</select></label></div><div className="pagination-controls"><button type="button" className="page-btn" disabled={safePage<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}><ChevronLeft/> Previous</button>{getPageNumbers(safePage,totalPages).map((p,i)=>p==="..."?<span className="page-ellipsis" key={"e"+i}>…</span>:<button type="button" key={p} className={"page-btn "+(p===safePage?"active":"")} onClick={()=>setPage(p)}>{p}</button>)}<button type="button" className="page-btn" disabled={safePage>=totalPages} onClick={()=>setPage(p=>Math.min(totalPages,p+1))}>Next <ChevronRight/></button></div></div>}<ContextMenu menu={menu} close={()=>setMenu(null)} items={menuItems}/>{renaming&&<RenameModal title="Rename Document" initialValue={renaming.documentName||renaming.originalFilename} close={()=>setRenaming(null)} onSave={async name=>{await put("documents",{...renaming,documentName:name,updatedAt:new Date().toISOString()});onRefresh();notify("Document renamed.")}}/>}{sharing&&<ShareModal item={sharing} itemType="document" folders={folders} perm={perm} close={()=>setSharing(null)} onDone={onRefresh} notify={notify}/>}</div>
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
async function downloadDoc(d, notify){
  const label = d?.documentName || d?.originalFilename || "this file";
  if(!(await askConfirm({ title:"Download Document", message:`Download "${label}"?`, confirmText:"Download" }))) return;
  if(d?.isLink){
    logAccess(ACTIONS.OPEN, d);
    window.open(d.linkUrl,"_blank","noopener,noreferrer");
    return;
  }
  try {
    const blob = await loadDocumentBlob(d);
    if(!blob){
      notify?.("File binary is not available for download. Please re-upload this file.","error");
      return;
    }
    logAccess(ACTIONS.DOWNLOAD, d);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = d.originalFilename || label;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 10000);
  } catch (err) {
    notify?.(err?.message || "Could not download this file.","error");
  }
}
function openLink(d){
  if(d?.linkUrl){ logAccess(ACTIONS.OPEN, d); window.open(d.linkUrl,"_blank","noopener,noreferrer"); }
}

function DocumentPage({docs,folders,cats,onRefresh,notify,perm={}}) {
  const {id}=useParams();
  const cached=docs.find(x=>x.id===id);
  const [fetchedDoc,setFetchedDoc]=useState(null);
  const [loadingDoc,setLoadingDoc]=useState(!cached);
  useEffect(()=>{
    if(cached){ setFetchedDoc(cached); setLoadingDoc(false); return; }
    let cancelled=false;
    setLoadingDoc(true);
    get("documents", id)
      .then(row=>{
        if(cancelled) return;
        const allowed=row ? filterAccessibleDocs([row], folders, perm) : [];
        setFetchedDoc(allowed[0] || null);
      })
      .catch(()=>{ if(!cancelled) setFetchedDoc(null); })
      .finally(()=>{ if(!cancelled) setLoadingDoc(false); });
    return ()=>{ cancelled=true; };
  },[id, cached, folders, perm.isAdmin, perm.userId]);
  const d=cached||fetchedDoc;
  const [editing,setEditing]=useState(false); const [preview,setPreview]=useState(false); const [sharing,setSharing]=useState(false); const [busy,setBusy]=useState(false); const [deleting,setDeleting]=useState(false); const targetFolderId=d?.subfolderId||d?.folderId; const folder=folders.find(f=>f.id===targetFolderId); const folderTrail=useMemo(()=>{if(!targetFolderId)return[];const trail=[],seen=new Set();let curr=folders.find(f=>f.id===targetFolderId);while(curr&&!seen.has(curr.id)){seen.add(curr.id);trail.unshift(curr);curr=curr.parentFolderId?folders.find(f=>f.id===curr.parentFolderId):null;}return trail;},[targetFolderId,folders]); if(loadingDoc) return <div className="empty"><RefreshCw className="spin"/><h3>Loading document…</h3></div>; if(!d)return <Empty title="Document not found" text="The document may have been deleted."/>; const ext=d.isLink?(d.linkType||"link"):d.originalFilename.split(".").pop().toLowerCase(); const dp=getEffectiveItemPerms(d,perm,folders,false); const hasCatAccess=perm.isAdmin||(perm.sections||[]).includes(d.categoryId);
 const saveMeta=async e=>{e.preventDefault(); const fd=new FormData(e.currentTarget); if(!(await askConfirm({ title:"Save Changes", message:`Save changes to "${fd.get("name")||d.documentName}"?`, confirmText:"Save Changes" }))) return; Object.assign(d,{documentName:fd.get("name"),documentDate:fd.get("date"),tags:fd.get("tags").split(",").map(x=>x.trim()).filter(Boolean),updatedAt:new Date().toISOString()}); if(d.isLink&&fd.get("linkUrl"))d.linkUrl=fd.get("linkUrl"); if(d.categoryId==="agreement")Object.assign(d,{applicationStartDate:fd.get("appStart"),applicationEndDate:fd.get("appEnd"),agreementType:fd.get("agreementType"),partyToAgreement:fd.get("agreementParty")}); await put("documents",d); setEditing(false); onRefresh(); notify("Document information updated.");};
 const removeIt=async()=>{if(await askConfirm({ title:"Delete Document", message:"Are you sure you want to delete this document?", confirmText:"Delete", danger:true })){setDeleting(true);try{await logAccess(ACTIONS.DELETE, d);await deleteDocument(d.id);await new Promise(r=>setTimeout(r,260));onRefresh();notify("Document deleted.");}finally{setDeleting(false);}}}
 const reprocess=async()=>{if(d.isLink){notify("Links cannot be reprocessed.","error");return;} setBusy(true); await reprocessDocument(d,s=>{}); setBusy(false); onRefresh(); notify(d.processingStatus==="Completed ✓"?"Text extraction completed.":"Text extraction failed.","success");};
 return <><div className="breadcrumbs"><NavLink to={hasCatAccess?("/category/"+d.categoryId):"/shared"}>{hasCatAccess?"Workspace":"Shared Folders"}</NavLink>{folderTrail.map(f=><React.Fragment key={f.id}><ChevronRight/><NavLink to={"/folder/"+f.id}>{f.name}</NavLink></React.Fragment>)}<ChevronRight/><span>{d.documentName}</span></div>
 <div className="detail-layout"><section className={"panel detail"+(deleting?" card-deleting":"")}><div className="detail-top"><div className="large-file-icon">{iconFor(d)}</div><div><span className="type">{ext.toUpperCase()}</span><h1>{d.documentName}</h1><p>{d.isLink?(d.linkUrl||"External link"):(d.originalFilename)}</p></div><div className="detail-actions">
 {d.isLink?(<>{dp.canView&&<button className="secondary" onClick={()=>setPreview(true)}><Eye/> Preview</button>}{dp.canView&&<button className="secondary" onClick={()=>openLink(d)}><ExternalLink/> Open Link</button>}</>):(<>{dp.canView&&<button className="secondary" onClick={()=>setPreview(true)}><Eye/> Preview</button>}{dp.canDownload&&<button className="secondary" onClick={()=>downloadDoc(d,notify)}><Download/> Download</button>}</>)}
 {dp.canEdit&&<button className="secondary" onClick={()=>setEditing(!editing)}><Pencil/> Edit</button>}
 {dp.canShare&&<button className="secondary" onClick={()=>setSharing(true)}><Share2/> Share</button>}
 {dp.canDelete&&<button className="danger ghost" disabled={deleting} onClick={removeIt}>{deleting?<RefreshCw className="spin"/>:<Trash2/>}</button>}
 </div></div>
 {dp.canEdit&&editing?<form className="edit-form" onSubmit={saveMeta}><label>Document Name<input name="name" defaultValue={d.documentName} required/></label><label>Document Date<input type="date" name="date" defaultValue={d.documentDate} required/></label><label>Tags<input name="tags" defaultValue={(d.tags||[]).join(", ")}/></label>{d.isLink&&<label style={{gridColumn:"1/-1"}}>Link URL<input name="linkUrl" defaultValue={d.linkUrl} required/></label>}{d.categoryId==="agreement"&&<><label>Application Start Date<input type="date" name="appStart" defaultValue={d.applicationStartDate} required/></label><label>Application End Date<input type="date" name="appEnd" defaultValue={d.applicationEndDate} required/></label><label>Type of Agreement<input name="agreementType" defaultValue={d.agreementType} required/></label><label>Party to the Agreement<input name="agreementParty" defaultValue={d.partyToAgreement} required/></label></>}<button className="primary"><Save/> Save Changes</button></form>:<div className="metadata-grid">{[["Document Date",fmtDate(d.documentDate)],["Category",cats.find(c=>c.id===d.categoryId)?.name],["Folder",folder?.name],["Subfolder",folders.find(f=>f.id===d.subfolderId)?.name||"—"],["File Type",ext.toUpperCase()],["File Size",d.isLink?"—":fmtSize(d.fileSize)],["Uploaded",fmtDate(d.uploadedAt)],["Status",d.processingStatus]].map(([a,b])=><div key={a}><small>{a}</small><b>{b||"—"}</b></div>)}{d.categoryId==="agreement"&&<><div><small>Agreement Type</small><b>{d.agreementType||"—"}</b></div><div><small>Party to Agreement</small><b>{d.partyToAgreement||"—"}</b></div><div><small>Application Start Date</small><b>{fmtDate(d.applicationStartDate)}</b></div><div><small>Application End Date</small><b>{fmtDate(d.applicationEndDate)}</b></div></>}{d.isLink&&<><div><small>Link Type</small><b>{(d.linkType||"link").toUpperCase()}</b></div><div style={{gridColumn:"1/-1"}}><small>Link URL</small><b style={{wordBreak:"break-all"}}>{d.linkUrl}</b></div></>}</div>}
 <div className="tag-section"><b>Tags</b><div className="tag-row">{(d.tags||[]).map(t=><span className="tag" key={t}><Tag/>{t}</span>)}{!(d.tags||[]).length&&<span className="muted">No tags</span>}</div></div>
 {dp.canEdit&&!d.isLink&&<div className="extracted"><div><h2>Extracted Text</h2><span className={"status "+(d.extractedText?"done":"warn")}>{d.extractedText?"Searchable":"Not available"}</span></div><pre>{d.extractedText||"No extracted text is currently available for this document."}</pre><button className="secondary" disabled={busy} onClick={reprocess}><RefreshCw/> {busy?"Processing…":"Reprocess OCR / Text"}</button></div>}
 </section></div>{preview&&<PreviewModal d={d} ext={ext} close={()=>setPreview(false)}/>}{sharing&&<ShareModal item={d} itemType="document" folders={folders} perm={perm} close={()=>setSharing(false)} onDone={onRefresh} notify={notify}/>}</> }

function PreviewModal({d,ext,close}) {
  const [url, setUrl] = useState("");
  const [blob, setBlob] = useState(d.fileBlob || null);
  const [blobErr, setBlobErr] = useState("");

  useEffect(() => {
    let active = true;
    setBlobErr("");
    if (d.fileBlob) { setBlob(d.fileBlob); return; }
    if (d.isLink || !d.storagePath) { setBlob(null); return; }
    loadDocumentBlob(d)
      .then(b => { if (active) setBlob(b); })
      .catch(err => { if (active) setBlobErr(err?.message || "Could not load file."); });
    return () => { active = false; };
  }, [d]);

  useEffect(() => {
    if (!blob) { setUrl(d.linkUrl || ""); return; }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob, d.linkUrl]);

  const isImg = ["jpg","jpeg","png","gif","webp","bmp","svg","ico","avif"].includes(ext);
  const isSheet = ["xls","xlsx","xlsm","xlsb","ods","csv","tsv"].includes(ext);
  const isPpt = ["pptx","ppt"].includes(ext);
  const isVideo = ["mp4","webm","mov","mkv","avi"].includes(ext);
  const isAudio = ["mp3","wav","ogg","m4a","aac","flac"].includes(ext);
  const isText = ["txt","md","json","xml","html","htm","css","js","ts","jsx","tsx","log","yaml","yml","ini","rtf"].includes(ext) || d.fileType?.startsWith("text/");

  return createPortal(
    <div className="modal-backdrop" onClick={close}>
      <div className="modal preview-modal" onClick={e=>e.stopPropagation()}>
        <div className="modal-head">
          <div style={{minWidth:0}}>
            <b>{d.documentName || "Preview"}</b>
            <span>{d.originalFilename || d.linkUrl || ""}</span>
          </div>
          <button type="button" className="icon-btn" onClick={close}><X/></button>
        </div>
        <div className="preview-body">
          <React.Suspense fallback={<div className="preview-loading"><div className="loading-spinner"/><p>Loading viewer…</p></div>}>
          {d.isLink ? (
            d.linkType==="image"
              ? <ImageViewer url={d.linkUrl} title={d.documentName}/>
              : <UnsupportedViewer d={d}/>
          ) : blobErr ? (
            <div className="preview-fallback"><AlertCircle/><h3>Could not load file</h3><p>{blobErr}</p></div>
          ) : !blob ? (
            <div className="preview-loading"><div className="loading-spinner"/><p>Loading preview…</p></div>
          ) : ext === "pdf" ? (
            <CustomPdfViewer fileBlob={blob}/>
          ) : isImg ? (
            url ? <ImageViewer url={url} title={d.documentName || d.originalFilename}/> : <div className="preview-loading"><div className="loading-spinner"/></div>
          ) : ext === "docx" ? (
            <DocxPaperViewer fileBlob={blob} fallbackText={d.extractedText}/>
          ) : isSheet ? (
            <ExcelSheetViewer fileBlob={blob}/>
          ) : isPpt ? (
            <PptxSlideViewer fileBlob={blob} fallbackText={d.extractedText}/>
          ) : isVideo ? (
            url ? <MediaViewer url={url} kind="video" title={d.documentName || d.originalFilename}/> : <div className="preview-loading"><div className="loading-spinner"/></div>
          ) : isAudio ? (
            url ? <MediaViewer url={url} kind="audio" title={d.documentName || d.originalFilename}/> : <div className="preview-loading"><div className="loading-spinner"/></div>
          ) : isText ? (
            <TextPaperViewer text={d.extractedText} fileBlob={blob}/>
          ) : (
            <UnsupportedViewer d={d}/>
          )}
          </React.Suspense>
        </div>
      </div>
    </div>,
    document.body
  );
}

function UploadProgress({status, fileName}) {
  const m = String(status || "").match(/(\d+)%/);
  const pct = m ? Math.min(100, Math.max(8, parseInt(m[1], 10))) : null;
  return (
    <div className="upload-progress-card">
      <div className="upload-progress-head">
        <span className="upload-anim-icon"><UploadCloud /></span>
        <div className="upload-progress-copy">
          <b>{fileName || "Uploading file…"}</b>
          <span>{status || "Uploading & processing…"}</span>
        </div>
        {pct !== null && <span className="upload-pct">{pct}%</span>}
      </div>
      <div className="upload-bar-track">
        <div
          className={"upload-bar-fill " + (pct === null ? "indeterminate" : "")}
          style={pct !== null ? { width: `${pct}%` } : undefined}
        />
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

  return createPortal(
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
              : <><UploadCloud/><b>Drop the agreement file here</b><span>or click to browse • PDF, Word, Excel, PowerPoint, Images &amp; more</span></>
            }
            <input type="file"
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

          {busy && <UploadProgress status={status} fileName={file?.name}/>}
          <div className="modal-actions">
            <button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
            <button className="primary" disabled={busy||!file}>{busy?<><RefreshCw className="spin"/> Uploading…</>:"Upload Agreement"}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

/* ── Generic upload modal (supports 1..10 files step-by-step) ── */
function UploadModal({categoryId,folderId,documentOnly=false,close,onDone,notify}) {
  const today = new Date().toISOString().slice(0,10);
  const [cats,setCats]=useState([]);
  const [folders,setFolders]=useState([]);
  const [defaultCat,setDefaultCat]=useState(categoryId||"finance");
  const [defaultFolder,setDefaultFolder]=useState(folderId||"");
  const [items,setItems]=useState([]);
  const [stepIdx,setStepIdx]=useState(0);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");

  useEffect(()=>{
    Promise.all([all("categories"),all("folders")]).then(([c,f])=>{
      setCats(c); setFolders(f);
      if(!categoryId){
        const dc=c[0]?.id||"finance";
        const df=f.find(x=>x.categoryId===dc&&!x.parentFolderId)?.id||"";
        setDefaultCat(dc); setDefaultFolder(df);
        setItems(prev=>prev.map(it=>it.folder?it:{...it,cat:dc,folder:df}));
      }
    });
  },[]);

  useEffect(()=>{
    if(categoryId){
      const df=folderId||folders.find(f=>f.categoryId===categoryId&&!f.parentFolderId)?.id||"";
      setDefaultFolder(df);
      setItems(prev=>prev.map(it=>it.folder?it:{...it,cat:categoryId,folder:df}));
    }
  },[categoryId,folderId,folders]);

  const onFilesPick = e => {
    const picked = Array.from(e.target.files || []);
    if (!picked.length) return;
    let list = picked;
    if (picked.length > 10) {
      notify("You can upload up to 10 documents at a time. Only the first 10 were selected.", "error");
      list = picked.slice(0, 10);
    }
    setItems(list.map(f => ({
      file: f,
      name: f.name.replace(/\.[^.]+$/, ""),
      date: today,
      cat: categoryId || defaultCat,
      folder: folderId || defaultFolder,
      sub: "",
      tags: "",
      appStart: "",
      appEnd: "",
      agreementType: "",
      agreementParty: "",
    })));
    setStepIdx(0);
  };

  const curr = items[stepIdx] || {
    file: null, name: "", date: today, cat: defaultCat, folder: defaultFolder,
    sub: "", tags: "", appStart: "", appEnd: "", agreementType: "", agreementParty: ""
  };
  const patchCurr = patch => setItems(prev => prev.map((it, i) => i === stepIdx ? { ...it, ...patch } : it));

  const main = folders.filter(f => f.categoryId === curr.cat && !f.parentFolderId);
  const subs = folders.filter(f => f.parentFolderId === curr.folder);

  const validateItem = it => {
    if (!it?.file || !it.folder) { notify("Please select a file and folder.", "error"); return false; }
    if (!it.name.trim()) { notify("Please enter a document name.", "error"); return false; }
    if (it.cat === "agreement" && !documentOnly) {
      if (!it.appStart || !it.appEnd || !it.agreementType.trim() || !it.agreementParty.trim()) {
        notify("Please fill in all agreement details.", "error");
        return false;
      }
      if (it.appEnd < it.appStart) {
        notify("Application end date must be after the start date.", "error");
        return false;
      }
    }
    return true;
  };

  const goNext = () => {
    if (!validateItem(curr)) return;
    setStepIdx(i => Math.min(items.length - 1, i + 1));
  };

  const submit = async e => {
    e.preventDefault();
    if (!items.length) return notify("Please select at least one file.", "error");
    if (!validateItem(curr)) return;
    for (let i = 0; i < items.length; i++) {
      if (!validateItem(items[i])) { setStepIdx(i); return; }
    }
    setBusy(true);
    try {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const prefix = items.length > 1 ? `[${i + 1}/${items.length}] ` : "";
        const metadata = {
          documentName: it.name.trim() || it.file.name,
          documentDate: it.date,
          categoryId: it.cat,
          folderId: it.folder,
          subfolderId: it.sub,
          tags: it.tags.split(",").map(x => x.trim()).filter(Boolean),
        };
        if (it.cat === "agreement" && !documentOnly) {
          Object.assign(metadata, {
            applicationStartDate: it.appStart,
            applicationEndDate: it.appEnd,
            agreementType: it.agreementType.trim(),
            partyToAgreement: it.agreementParty.trim(),
          });
        }
        await saveDocument({ file: it.file, metadata, onStatus: s => setStatus(prefix + s) });
      }
      notify(`${items.length} document${items.length === 1 ? "" : "s"} uploaded successfully.`);
      onDone();
      close();
    } catch (err) {
      notify(err.message || "Upload failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  const isMulti = items.length > 1;
  const isLast = !isMulti || stepIdx === items.length - 1;

  return createPortal(
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-head">
          <div>
            <b>Upload Document{isMulti ? `s (${items.length} selected)` : ""}</b>
            <span>Max 10 documents at a time • Saved to workspace &amp; Supabase</span>
          </div>
          <button type="button" className="icon-btn" disabled={busy} onClick={close}><X/></button>
        </div>
        <form onSubmit={submit} className="modal-body">
          <label className="dropzone">
            {items.length > 0 ? (
              <>
                <CheckCircle2/>
                <b>{isMulti ? `${items.length} files selected` : curr.file.name}</b>
                <span>{isMulti ? `Editing ${stepIdx + 1} of ${items.length}: ${curr.file.name} (${fmtSize(curr.file.size)})` : `${fmtSize(curr.file.size)} • click to replace`}</span>
              </>
            ) : (
              <>
                <UploadCloud/>
                <b>Drop documents here (up to 10 files)</b>
                <span>or click to browse • PDF, Word, Excel, PowerPoint, Images &amp; more</span>
              </>
            )}
            <input type="file" multiple onChange={onFilesPick}/>
          </label>

          {isMulti && (
            <div className="upload-step-bar">
              <span className="upload-step-pill">Document {stepIdx + 1} of {items.length}</span>
              <span className="upload-step-file" title={curr.file?.name}>{curr.file?.name}</span>
              <div className="upload-step-dots">
                {items.map((_, i) => (
                  <button key={i} type="button" className={"step-dot " + (i === stepIdx ? "active" : "")} onClick={() => setStepIdx(i)} title={`Document ${i + 1}`}/>
                ))}
              </div>
            </div>
          )}

          <div className="form-grid">
            <label>Document Name<input value={curr.name} onChange={e=>patchCurr({name:e.target.value})} required/></label>
            <label>Document Date<input type="date" value={curr.date} onChange={e=>patchCurr({date:e.target.value})} required/></label>
            {!folderId&&<>
              <label>Category<select value={curr.cat} onChange={e=>patchCurr({cat:e.target.value,folder:"",sub:""})}>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>Main Folder<select value={curr.folder} onChange={e=>patchCurr({folder:e.target.value,sub:""})} required><option value="">Select folder</option>{main.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
              <label>Subfolder (optional)<select value={curr.sub} onChange={e=>patchCurr({sub:e.target.value})}><option value="">No subfolder</option>{subs.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
            </>}
            <label>Tags<input value={curr.tags} onChange={e=>patchCurr({tags:e.target.value})} placeholder="Board, Compliance, 2026"/></label>
            {curr.cat==="agreement"&&!documentOnly&&<>
              <label>Application Start Date<input type="date" value={curr.appStart} onChange={e=>patchCurr({appStart:e.target.value})} required/></label>
              <label>Application End Date<input type="date" value={curr.appEnd} onChange={e=>patchCurr({appEnd:e.target.value})} required/></label>
              <label>Type of Agreement<input value={curr.agreementType} onChange={e=>patchCurr({agreementType:e.target.value})} placeholder="e.g. Service, NDA, Lease" required/></label>
              <label>Party to the Agreement<input value={curr.agreementParty} onChange={e=>patchCurr({agreementParty:e.target.value})} placeholder="e.g. Vendor / Partner name" required/></label>
            </>}
          </div>

          {busy&&<UploadProgress status={status} fileName={curr.file?.name}/>}
          <div className="modal-actions">
            <button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
            {isMulti && stepIdx > 0 && (
              <button type="button" className="secondary" disabled={busy} onClick={()=>setStepIdx(i=>Math.max(0,i-1))}><ChevronLeft/> Previous</button>
            )}
            {!isLast ? (
              <button type="button" className="primary" disabled={busy || !items.length} onClick={goNext}>Next <ChevronRight/></button>
            ) : (
              <button type="submit" className="primary" disabled={busy || !items.length}>{busy?<><RefreshCw className="spin"/> Uploading…</>:(isMulti?`Upload All (${items.length})`:"Upload & Process")}</button>
            )}
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

function CreateFolder({categoryId,onDone,notify}) {const [open,setOpen]=useState(false); return <>{<button className="secondary" onClick={()=>setOpen(true)}><FolderPlus/> Create Folder</button>}{open&&<FolderModal categoryId={categoryId} close={()=>setOpen(false)} onDone={onDone} notify={notify}/>}</>}
function CreateSubfolder({parentId,categoryId,onDone,notify}) {const [open,setOpen]=useState(false); return <>{<button className="secondary" onClick={()=>setOpen(true)}><Plus/> Create Subfolder</button>}{open&&<FolderModal categoryId={categoryId} parentId={parentId} close={()=>setOpen(false)} onDone={onDone} notify={notify}/>}</>}
function FolderModal({categoryId,parentId,close,onDone,notify}) {const submit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);await put("folders",{id:crypto.randomUUID(),name:f.get("name"),categoryId,parentFolderId:parentId||null,description:f.get("description")||"",createdAt:new Date().toISOString()});onDone();notify(parentId?"Subfolder created successfully.":"Folder created successfully.");close()};return createPortal(<div className="modal-backdrop"><div className="modal small-modal"><div className="modal-head"><div><b>{parentId?"Create Subfolder":"Create New Folder"}</b><span>Folders are persisted locally</span></div><button className="icon-btn" onClick={close}><X/></button></div><form className="modal-body" onSubmit={submit}><label>Folder Name<input name="name" required autoFocus/></label><label>Description<textarea name="description" rows="3"/></label><div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary"><Plus/> Create</button></div></form></div></div>, document.body)}

function Empty({title,text,action}){return <div className="empty"><div className="empty-icon"><Folder/></div><h3>{title}</h3><p>{text}</p>{action}</div>}
function Settings({docs,folders,cats=[],onRefresh,notify}) {
  const [importing,setImporting]=useState(false);
  const [sectionOpen,setSectionOpen]=useState(false);
  const [renamingSec,setRenamingSec]=useState(null);
  const bytes=docs.reduce((a,d)=>a+(d.fileSize||0),0);
  const customCats=cats.filter(c=>c.isCustom);

  const doExport=async()=>{const blob=await exportBackup();const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`dms-backup-${new Date().toISOString().slice(0,10)}.zip`;a.click();notify("Backup exported successfully.");};
  const doImport=async e=>{const f=e.target.files[0];if(!f)return;setImporting(true);try{await importBackup(f);onRefresh();notify("Backup imported successfully.")}catch(err){notify("Import failed: "+err.message,"error")}finally{setImporting(false)}};
  const clear=async()=>{if(await askConfirm({ title:"Clear Local Data", message:"This will permanently clear all local DMS data. Continue?", confirmText:"Clear All Data", danger:true })){for(const s of ["documents","folders","categories","tags","settings","auditLog"])await clearStore(s);localStorage.removeItem("dms-theme");location.reload()}};

  const createSection=async e=>{
    e.preventDefault();
    const fd=new FormData(e.currentTarget);
    const name=String(fd.get("name")||"").trim();
    const description=String(fd.get("description")||"").trim();
    if(!name) return;
    const baseSlug=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"section";
    const id=cats.some(c=>c.id===baseSlug)?`${baseSlug}-${crypto.randomUUID().slice(0,6)}`:baseSlug;
    await put("categories",{id,name,description:description||`${name} documents`,isCustom:true,createdAt:new Date().toISOString()});
    onRefresh();
    setSectionOpen(false);
    notify(`Sidebar section "${name}" created.`);
  };

  const deleteSection=async sec=>{
    const ok = await askConfirm({ title:"Delete Sidebar Section", message:`Delete sidebar section "${sec.name}" and all folders/documents inside it?`, confirmText:"Delete", danger:true });
    if(!ok) return;
    const secDocs=docs.filter(d=>d.categoryId===sec.id);
    for(const d of secDocs) await deleteDocument(d.id);
    const secFolders=folders.filter(f=>f.categoryId===sec.id);
    for(const f of secFolders) await remove("folders",f.id);
    await remove("categories",sec.id);
    onRefresh();
    notify(`Sidebar section "${sec.name}" deleted.`);
  };

  return <><PageHeading title="Settings" subtitle="Manage local storage, sidebar sections, backup and application preferences"/><div className="settings-grid">
    <section className="panel setting"><div className="setting-icon"><FolderPlus/></div><div style={{flex:1}}><h2>Sidebar Sections</h2><p>Create custom top-level sections in the sidebar (like Agreement or Finance).</p><button className="primary" onClick={()=>setSectionOpen(true)}><Plus/> Create Sidebar Section</button>
      {customCats.length>0&&<div style={{marginTop:14,display:"flex",flexDirection:"column",gap:6}}>
        {customCats.map(c=><div key={c.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,padding:"7px 10px",border:"1px solid #e5e9f1",borderRadius:8,fontSize:12}}>
          <div style={{minWidth:0}}><b style={{display:"block"}}>{c.name}</b>{c.description&&<small style={{color:"#98a2b3",fontSize:10}}>{c.description}</small>}</div>
          <div className="row-actions"><button type="button" title="Rename" onClick={()=>setRenamingSec(c)}><Pencil/></button><button type="button" title="Delete" onClick={()=>deleteSection(c)}><Trash2/></button></div>
        </div>)}
      </div>}
    </div></section>
    <section className="panel setting"><div className="setting-icon"><HardDrive/></div><div><h2>Storage</h2><p>Documents are stored in IndexedDB. Preferences use LocalStorage.</p><div className="setting-metrics"><b>{fmtSize(bytes)}<small>Estimated used</small></b><b>{docs.length}<small>Documents</small></b><b>{folders.length}<small>Folders</small></b></div></div></section>
    <section className="panel setting"><div className="setting-icon"><Download/></div><div><h2>Export DMS Data</h2><p>Download metadata, folders, tags, extracted text and original files as a ZIP backup.</p><button className="primary" onClick={doExport}><Download/> Export Backup</button></div></section>
    <section className="panel setting"><div className="setting-icon"><UploadCloud/></div><div><h2>Import DMS Backup</h2><p>Restore a previously exported DMS ZIP into this browser.</p><label className="secondary file-button"><Upload/> {importing?"Importing…":"Choose Backup"}<input type="file" accept=".zip" onChange={doImport}/></label></div></section>
    <section className="panel setting danger-setting"><div className="setting-icon"><Trash2/></div><div><h2>Clear Local Data</h2><p>Delete every locally stored document, folder and configuration.</p><button className="danger" onClick={clear}><Trash2/> Clear Local Data</button></div></section>
  </div><div className="local-notice"><Database/><div><b>Local Demo Workspace</b><p>This DMS has no backend authentication or cloud security. Data lives in the current browser profile. Export backups regularly.</p></div></div>
  {sectionOpen&&createPortal(<div className="modal-backdrop" onClick={()=>setSectionOpen(false)}><div className="modal small-modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><b>Create Sidebar Section</b><span>Appears in the main sidebar navigation</span></div><button type="button" className="icon-btn" onClick={()=>setSectionOpen(false)}><X/></button></div><form className="modal-body" onSubmit={createSection}><label>Section Name<input name="name" placeholder="e.g. HR Policies, Legal, Compliance" required autoFocus/></label><label>Description<textarea name="description" rows="3" placeholder="Optional description"/></label><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setSectionOpen(false)}>Cancel</button><button className="primary"><Plus/> Create Section</button></div></form></div></div>, document.body)}
  {renamingSec&&<RenameModal title="Rename Sidebar Section" initialValue={renamingSec.name} close={()=>setRenamingSec(null)} onSave={async name=>{await put("categories",{...renamingSec,name});onRefresh();notify("Sidebar section renamed.")}}/>}
  </>}

function AdminPanel({cats=[],notify}) {
  const [users, setUsers] = useState(()=>getUsers().filter(u=>u.role==="employee"));
  const [showModal, setShowModal] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const sectionList = cats.length ? cats.map(c=>({id:c.id,label:c.name})) : ALL_SECTIONS;

  const refresh = async () => {
    if (isSupabaseConfigured) {
      try {
        const remote = await listEmployeeProfiles();
        setUsers(remote);
        return;
      } catch (e) {
        console.warn("Could not load Supabase profiles:", e.message);
      }
    }
    setUsers(getUsers().filter(u=>u.role==="employee"));
  };

  useEffect(() => { refresh(); }, []);

  const deleteUser = async (id) => {
    const ok = await askConfirm({ title:"Delete Account", message:"Are you sure you want to delete this account?", confirmText:"Delete", danger:true });
    if(!ok) return;
    try {
      if (isSupabaseConfigured) await deleteEmployeeAccount(id);
      const all = getUsers().filter(u=>u.id!==id);
      saveUsers(all);
      await refresh();
      notify("Account deleted.");
    } catch (err) {
      notify(err?.message || "Could not delete account.","error");
    }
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
            <td><div className="doc-name"><span className="file-icon" style={{background:"#e8f0fe",color:"#1a73e8"}}><b style={{fontSize:10}}>{u.initials}</b></span><div><b className="account-name">{u.name}</b><small>{u.email}</small></div></div></td>
            <td><small>{u.email}</small></td>
            <td><div className="tag-row">{(u.permissions.sections||[]).map(s=><span className="tag" key={s}>{sectionList.find(x=>x.id===s)?.label||s}</span>)}</div></td>
            <td><div className="tag-row">
              {u.permissions.canUpload&&<span className="tag" style={{background:"#e8f5e9",color:"#2e7d32"}}>Upload</span>}
              {u.permissions.canDownload&&<span className="tag" style={{background:"#e3f2fd",color:"#1565c0"}}>Download</span>}
              {u.permissions.canPreview&&<span className="tag" style={{background:"#f3e5f5",color:"#6a1b9a"}}>Preview</span>}
              {u.permissions.canEdit&&<span className="tag" style={{background:"#fff3e0",color:"#e65100"}}>Edit</span>}
              {u.permissions.canShare&&<span className="tag" style={{background:"#eef2ff",color:"#4338ca"}}>Share</span>}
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

    {showModal&&<UserModal user={editUser} sections={sectionList} notify={notify} onClose={()=>setShowModal(false)} onResetPassword={u=>{
      const all = getUsers();
      const idx = all.findIndex(x=>x.id===u.id);
      if(idx>=0){ all[idx]=u; saveUsers(all); refresh(); }
    }} onSave={async (u)=>{
      try {
        if (isSupabaseConfigured) {
          if (editUser) {
            await updateEmployeeAccount(u);
          } else {
            const created = await createEmployeeAccount(u);
            u = { ...u, id: created.id };
          }
        }
        const all = getUsers();
        const idx = all.findIndex(x=>x.id===u.id);
        if(idx>=0) all[idx]=u; else all.push(u);
        saveUsers(all);
        await refresh();
        setShowModal(false);
        notify(editUser?"Account updated.":"Account created.");
      } catch (err) {
        notify(err?.message || "Could not save account.","error");
      }
    }}/>}
  </>;
}

function generatePassword(len = 10) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$%";
  let out = "";
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  for (let i = 0; i < len; i++) out += chars[arr[i] % chars.length];
  return out;
}

function UserModal({user, sections=ALL_SECTIONS, notify, onClose, onResetPassword, onSave}) {
  const isEdit = !!user;
  const [name,     setName]     = useState(user?.name||"");
  const [email,    setEmail]    = useState(user?.email||"");
  const [password, setPassword] = useState("");
  const [initials, setInitials] = useState(user?.initials||"");
  const [perm, setPerm] = useState(user?.permissions || {
    canUpload:false, canDownload:false, canPreview:false, canEdit:false, canShare:false, canDelete:false,
    sections:[]
  });
  const [resetPwd, setResetPwd] = useState(null);
  const [copied,   setCopied]   = useState(false);

  const toggle = (key) => setPerm(p=>({...p, [key]:!p[key]}));
  const toggleSection = (id) => setPerm(p=>({...p, sections: p.sections.includes(id) ? p.sections.filter(s=>s!==id) : [...p.sections,id]}));

  const handleResetPassword = async () => {
    const ok = await askConfirm({
      title: "Reset Password",
      message: `Auto-generate a new password for "${user.name}"?`,
      confirmText: "Reset Password",
      danger: true
    });
    if(!ok) return;
    const newPwd = generatePassword(10);
    onResetPassword?.({ ...user, password: newPwd });
    setCopied(false);
    setResetPwd(newPwd);
    notify?.("Password reset successfully.");
  };

  const copyPwd = async () => {
    if(!resetPwd) return;
    try {
      await navigator.clipboard.writeText(resetPwd);
      setCopied(true);
      setTimeout(()=>setCopied(false), 2000);
    } catch {
      notify?.("Could not copy to clipboard.","error");
    }
  };

  const submit = async e => {
    e.preventDefault();
    if(!email||(!isEdit&&!password)||!name) return;
    // check duplicate email (skip self)
    const existing = getUsers().find(u=>u.email===email.trim().toLowerCase()&&u.id!==user?.id);
    if(existing){await showAlert({ title:"Duplicate Email", message:"An account with this email already exists." });return;}
    if(!(await askConfirm({ title: isEdit ? "Save Account Changes" : "Create Employee Account", message: isEdit ? `Save changes for "${name.trim()}"?` : `Create employee account for "${name.trim()}"?`, confirmText: isEdit ? "Save Changes" : "Create Account" }))) return;
    onSave({
      id: user?.id || crypto.randomUUID(),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password: isEdit ? user.password : password,
      initials: initials.trim().toUpperCase().slice(0,2) || name.trim().slice(0,2).toUpperCase(),
      role: "employee",
      permissions: perm
    });
  };

  return <>
    {createPortal(<div className="modal-backdrop"><div className="modal" style={{width:"min(620px,100%)"}}>
      <div className="modal-head"><div><b>{isEdit?"Edit Account":"Create Employee Account"}</b><span>Set login credentials and permissions</span></div><button type="button" className="icon-btn" onClick={onClose}><X/></button></div>
      <form className="modal-body" onSubmit={submit}>
        <div className="form-grid">
          <label>Full Name<input value={name} onChange={e=>setName(e.target.value)} required placeholder="e.g. John Doe"/></label>
          <label>Initials (2 chars)<input value={initials} onChange={e=>setInitials(e.target.value)} placeholder="e.g. JD" maxLength={2}/></label>
          <label>Email Address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="john@company.com"/></label>
          {isEdit
            ? <label>Password<button type="button" className="secondary" style={{marginTop:5,width:"100%",justifyContent:"center"}} onClick={handleResetPassword}><RefreshCw/> Reset Password</button></label>
            : <label>Password<input type="text" value={password} onChange={e=>setPassword(e.target.value)} required placeholder="Set a password"/></label>
          }
        </div>

      <div className="admin-section-title">Sidebar Access</div>
      <div className="perm-grid">
        {sections.map(s=><label key={s.id} className="perm-check">
          <input type="checkbox" checked={perm.sections.includes(s.id)} onChange={()=>toggleSection(s.id)}/>
          <span>{s.label}</span>
        </label>)}
      </div>

      <div className="admin-section-title">Document Permissions</div>
      <div className="perm-grid">
        {[["canUpload","Can Upload"],["canDownload","Can Download"],["canPreview","Can Preview"],["canEdit","Can Edit Metadata"],["canShare","Can Share"],["canDelete","Can Delete"]].map(([key,label])=><label key={key} className="perm-check">
          <input type="checkbox" checked={!!perm[key]} onChange={()=>toggle(key)}/>
          <span>{label}</span>
        </label>)}
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button className="primary">{isEdit?"Save Changes":"Create Account"}</button>
      </div>
    </form>
  </div></div>, document.body)}
  {resetPwd && createPortal(<div className="modal-backdrop" onClick={()=>setResetPwd(null)}><div className="modal small-modal" onClick={e=>e.stopPropagation()}>
    <div className="modal-head"><div><b>Password Reset</b><span>New auto-generated password for {user?.name}</span></div><button type="button" className="icon-btn" onClick={()=>setResetPwd(null)}><X/></button></div>
    <div className="modal-body">
      <p style={{margin:"0 0 12px",fontSize:12,color:"#667085"}}>Copy and share this new password securely. It will not be shown again.</p>
      <div style={{display:"flex",alignItems:"center",gap:8,padding:"10px 12px",border:"1px solid #dfe4ec",borderRadius:8,background:"#f8fafc"}}>
        <code style={{flex:1,fontSize:15,fontWeight:700,letterSpacing:"0.04em",color:"#101828",userSelect:"all"}}>{resetPwd}</code>
        <button type="button" className="primary" onClick={copyPwd}>{copied?<><CheckCircle2/> Copied!</>:"Copy"}</button>
      </div>
      <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setResetPwd(null)}>Done</button></div>
    </div>
  </div></div>, document.body)}
  </>;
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
  const Icon = action===ACTIONS.DELETE?Trash2:action===ACTIONS.DOWNLOAD?Download:action===ACTIONS.SHARE?Share2:ExternalLink;
  return <span className={"action-badge "+meta.tone}><Icon/>{meta.label}</span>;
}

function RecordOfAccess({cats=[],refresh,onRefresh,notify}) {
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
      if(x && ![l.documentName,l.originalFilename,l.email,l.name,l.sharedWithSummary].some(v=>(v||"").toLowerCase().includes(x))) return false;
      if(from && (l.timestamp||"").slice(0,10)<from) return false;
      if(to   && (l.timestamp||"").slice(0,10)>to)   return false;
      return true;
    });
  },[logs,action,account,query,from,to]);

  const counts=useMemo(()=>({
    total:logs.length,
    downloads:logs.filter(l=>l.action===ACTIONS.DOWNLOAD).length,
    opens:logs.filter(l=>l.action===ACTIONS.OPEN).length,
    shares:logs.filter(l=>l.action===ACTIONS.SHARE).length,
    deletes:logs.filter(l=>l.action===ACTIONS.DELETE).length,
  }),[logs]);

  const reset=()=>{ setAction("");setAccount("");setQuery("");setFrom("");setTo(""); };
  const hasFilters=!!(action||account||query||from||to);

  const exportCsv=()=>{
    const esc=v=>`"${String(v??"").replace(/"/g,'""')}"`;
    const rows=[
      ["When","Activity","Document","Original File","Shared With","Account","Email","Role","Category"],
      ...filtered.map(l=>[
        fmtDateTime(l.timestamp), ACTION_META[l.action]?.label||l.action, l.documentName,
        l.originalFilename, l.sharedWithSummary||"", l.name, l.email, roleLabel(l.role),
        cats.find(s=>s.id===l.categoryId)?.name||ALL_SECTIONS.find(s=>s.id===l.categoryId)?.label||l.categoryId||""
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
      <div className="stat"><div className="stat-icon"><Share2/></div><div><small>Shared</small><strong>{counts.shares}</strong></div></div>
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
          <option value={ACTIONS.SHARE}>Shared</option>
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
                <td><div className="audit-doc"><span className="file-icon">{l.itemType==="folder"?<Folder/>:iconFor({isLink:l.isLink,linkType:l.isLink?"link":"",originalFilename:l.originalFilename||l.documentName})}</span><div><b>{l.documentName}</b><small>{l.sharedWithSummary?`Shared with: ${l.sharedWithSummary}`:(l.originalFilename||(l.isLink?"External link":"—"))}</small></div></div></td>
                <td><div className="audit-account"><span className="mini-avatar">{l.initials||"?"}</span><div><b>{l.name}</b><small>{l.userId}</small></div></div></td>
                <td><span className="audit-email">{l.email}</span></td>
                <td><span className="role-pill">{roleLabel(l.role)}</span></td>
                <td><small>{cats.find(s=>s.id===l.categoryId)?.name||ALL_SECTIONS.find(s=>s.id===l.categoryId)?.label||l.categoryId||"—"}</small></td>
              </tr>)}</tbody>
            </table></div>
      }
    </section>
  </>;
}

export default App;
