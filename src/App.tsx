import {FeedbackProvider,FEEDBACK_UI_AVAILABLE} from './lib/feedback';
import Administration from './pages/Administration';
import {AdministrationProvider} from './lib/administration';
import { AUTH_UI_AVAILABLE, authUIEnabled } from './lib/auth-mode';
import { Route, Routes, Link } from 'react-router';
import Header from './components/Header';
import Footer from './components/Footer';
import RouteFocus from './components/RouteFocus';
import Home from './pages/Home';
import Events from './pages/Events';
import EventDetails from './pages/EventDetails';
import {PUBLIC_EVENTS_AVAILABLE} from './lib/public-events';
import Privacy from './pages/Privacy';
import Profile from './pages/Profile';
import DisplayCase from './pages/DisplayCase';
import News from './pages/News';
import NewsArticle from './pages/NewsArticle';
import Login from './pages/Login';
import Registration from './pages/Registration';
import Account from './pages/Account';
import VerifyEmail from './pages/VerifyEmail';
import LocalMail from './pages/LocalMail';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import UsersAdmin from './pages/UsersAdmin';
import ReactivateAccount from './pages/ReactivateAccount';
import AccountSecurity from './pages/AccountSecurity';
import MfaChallenge from './pages/MfaChallenge';
import { AuthProvider } from './lib/auth';
import {lazy,Suspense,useCallback,useState} from 'react';
import SiteNavigation from './components/SiteNavigation';
import './CSS/Workspace_style.css';

const RegistrationPreview=(import.meta.env.DEV||import.meta.env.VITE_AUTH_MODE==='hosted-dev')?lazy(()=>import('./pages/RegistrationPreview')):null;
const Feedback=lazy(()=>import('./pages/Feedback'));
function feedbackPage(admin=false){return <Suspense fallback={<section className="page-section"><h1>Feedback</h1><p role="status">Loading feedback…</p></section>}><Feedback admin={admin}/></Suspense>;}

export default function App() {
  const [menuOpen,setMenuOpen]=useState(false);
  const closeMenu=useCallback(()=>setMenuOpen(false),[setMenuOpen]);
  return (
    <AuthProvider><FeedbackProvider><AdministrationProvider><div className="site-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <SiteNavigation open={menuOpen} onClose={closeMenu}/>
      <Header onMenu={()=>setMenuOpen(true)}/>
      <main id="main-content" className="container main-content" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<Home />} />
          {RegistrationPreview&&<Route path="/preview/registration" element={<Suspense fallback={<p role="status">Loading registration preview…</p>}><RegistrationPreview/></Suspense>}/>}
          <Route path="/events" element={<Events />} />
          {PUBLIC_EVENTS_AVAILABLE&&<Route path="/events/:eventId" element={<EventDetails/>}/> }
          {PUBLIC_EVENTS_AVAILABLE&&<Route path="/events/:eventId/registration" element={<EventDetails/>}/> }
          {AUTH_UI_AVAILABLE && authUIEnabled() && <Route path="/manage" element={<Administration />} />}
          {AUTH_UI_AVAILABLE && authUIEnabled() && <Route path="/manage/users/:userId" element={<Administration />} />}
          {AUTH_UI_AVAILABLE && authUIEnabled() && <Route path="/manage/:section" element={<Administration />} />}
          {FEEDBACK_UI_AVAILABLE&&<><Route path="/account/feedback/*" element={feedbackPage()}/><Route path="/manage/feedback/*" element={feedbackPage(true)}/></>}
          <Route path="/news" element={<News />} />
          <Route path="/news/:slug" element={<NewsArticle />} />
          <Route path="/privacy" element={<Privacy />} />
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/reactivate" element={<ReactivateAccount />} />}
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/account/users" element={<UsersAdmin />} />}
          <Route path="/login" element={<Login />} />
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/mfa" element={<MfaChallenge />} />}
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/register" element={<Registration />} />}
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/account" element={<Account />} />}
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/account/profile" element={<Profile />} />}
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/account/profile/display-case" element={<DisplayCase />} />}
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/account/security" element={<AccountSecurity />} />}
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/verify-email" element={<VerifyEmail />} />}
          {import.meta.env.DEV && <Route path="/local-mail" element={<LocalMail />} />}
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/forgot-password" element={<ForgotPassword />} />}
          {(AUTH_UI_AVAILABLE && authUIEnabled()) && <Route path="/reset-password" element={<ResetPassword />} />}
          <Route path="*" element={
            <section className="page-section">
              <p className="eyebrow">404</p>
              <h1>Page not found</h1>
              <p>This address does not lead to a page. Head home to regroup.</p>
              <Link className="button" to="/">Back to home</Link>
            </section>
          } />
        </Routes>
      </main>
      <Footer />
      <RouteFocus />
    </div></AdministrationProvider></FeedbackProvider></AuthProvider>
  );
}
