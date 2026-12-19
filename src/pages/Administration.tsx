import {createElement} from 'react';
import type {ComponentType} from 'react';
import {Link,NavLink,Navigate,useParams} from 'react-router';
import EventActivityLog from '../components/EventActivityLog';
import LocationActivityLog from '../components/LocationActivityLog';
import UserActivityLog from '../components/UserActivityLog';
import {useAdministration} from '../lib/administration';
import {useAuth} from '../lib/auth';
import {administrationLogs,logDestination} from '../lib/navigation';
import type {Section} from '../lib/session-validation';
import {useNavigationPrefetch} from '../lib/use-navigation-prefetch';
import EventManagement from './EventManagement';
import Locations from './Locations';
import Members from './Members';
import NewsManagement from './NewsManagement';
import Roles,{RoleActivity,RolesLoading} from './Roles';
import '../CSS/Administration_style.css';

interface AdministrationSection {
  heading: string;
  View: ComponentType;
  loadingHeading?: string;
  Loading?: ComponentType;
  LogView?: ComponentType;
  logOnly?: boolean;
}

function FeedbackLink() {
  return <Link to="/manage/feedback">Open Feedback inbox</Link>;
}

const sections: Record<Section,AdministrationSection> = {
  news: {heading:'News',View:NewsManagement,loadingHeading:'Administration'},
  feedback: {heading:'Feedback',View:FeedbackLink},
  users: {heading:'Members',View:Members},
  roles: {heading:'Roles & Permissions',View:Roles,Loading:RolesLoading},
  events: {heading:'Events',View:EventManagement,LogView:EventActivityLog},
  activity: {heading:'Role Activity Log',View:RoleActivity,logOnly:true},
  userActivity: {heading:'User Log',View:UserActivityLog,logOnly:true},
  locations: {heading:'Locations',View:Locations,loadingHeading:'Administration',LogView:LocationActivityLog},
};

function isSection(value: string | undefined): value is Section {
  return value !== undefined && Object.hasOwn(sections,value);
}

export default function Administration() {
  const {section:routeSection,userId} = useParams();
  const {session,status} = useAuth();
  const access = useAdministration();
  const prefetch = useNavigationPrefetch();
  const log = administrationLogs.find(log=>log.route===routeSection);
  const requestedSection = userId ? 'users' : log?.section ?? routeSection;
  const section = isSection(requestedSection) ? requestedSection : undefined;
  const definition = section && sections[section];
  const pageClass = 'page-section administration-page'+(section==='users'?' members-workspace':'');

  if (status==='loading'||access.status==='loading') {
    const heading = routeSection==='logs' ? 'Logs' : 'Administration';
    const Loading = definition?.Loading;
    return <section className={pageClass} aria-busy="true">
      <h1>{definition?.loadingHeading ?? definition?.heading ?? heading}</h1>
      <div className="administration-nav administration-skeleton-nav" aria-hidden="true">
        <span>Overview</span><span>Members</span><span>Roles & Permissions</span><span>Events</span>
      </div>
      {Loading ? <Loading/> : <>
        <p role="status">Checking access…</p>
        <div className="panel administration-panel administration-skeleton" aria-hidden="true"/>
      </>}
    </section>;
  }
  if (status==='error'||access.status==='error') {
    return <section className="page-section"><h1>Administration unavailable</h1><p role="alert">Access could not be checked. Please reload to try again.</p></section>;
  }
  if (!session) {return <Navigate to="/login" replace/>;}
  if (routeSection==='logs') {
    const destination = logDestination('/manage/logs',access.sections);
    return destination ? <Navigate to={destination.path} replace/> : <section className="page-section"><h1>Access restricted</h1></section>;
  }
  if (requestedSection&&!section) {
    return <section className="page-section"><h1>Page not found</h1><Link to="/manage">Administration</Link></section>;
  }
  if (!access.sections.length||(section&&!access.sections.includes(section))) {
    return <section className="page-section"><h1>Access restricted</h1><p>You do not have permission to open this administration area.</p><Link to="/account">My account</Link></section>;
  }

  const View = (log && definition?.LogView) ?? definition?.View;
  return <section className={pageClass}>
    <h1>{log?.heading ?? definition?.heading ?? 'Administration'}</h1>
    {(log || definition?.logOnly) && <nav className="logs-navigation" aria-label="Logs">
      {administrationLogs.filter(log=>access.sections.includes(log.section)).map(log=>{
        const path = '/manage/'+log.route;
        return <NavLink key={log.route} to={path} onPointerEnter={()=>prefetch(path)} onFocus={()=>prefetch(path)}>{log.label}</NavLink>;
      })}
    </nav>}
    {View ? createElement(View) : <>
      <p>Choose an area to get started. Only areas available to your account are shown.</p>
      <div className="administration-grid">
        {access.sections.filter(section=>!sections[section].logOnly).map(section=>
          <Link className="panel administration-panel" key={section} to={'/manage/'+section}><h2>{sections[section].heading}</h2></Link>
        )}
        {logDestination('/manage/logs',access.sections) && <Link className="panel administration-panel" to="/manage/logs"
          onPointerEnter={()=>prefetch('/manage/logs')} onFocus={()=>prefetch('/manage/logs')}><h2>Logs</h2></Link>}
      </div>
    </>}
  </section>;
}
