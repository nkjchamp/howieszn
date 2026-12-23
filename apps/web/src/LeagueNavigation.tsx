import { useRef } from 'react';
import { Whistle, Fingerprint, BookOpen, ChevronDown, House, ListOrdered, LogOut, Newspaper, Shirt, SlidersHorizontal, Swords } from 'lucide-react';
import { Brand } from './Brand';
import type { View } from './usePages';
import './navigation.css';

type Navigate = (view: View | 'updates') => void;
type NavProps = { commissioner: boolean; view: View | 'practice' | 'updates'; navigate: Navigate };

function Destinations({ mobile = false, commissioner, view, navigate }: NavProps & { mobile?: boolean }) {
  const links = [
    { id: 'home', text: mobile ? 'Home' : 'League home', Icon: House },
    { id: 'setup', text: commissioner ? 'Set Up' : 'Rules', Icon: commissioner ? SlidersHorizontal : BookOpen },
    { id: 'draft', text: mobile ? 'Draft' : 'Draft room', Icon: ListOrdered },
    { id: 'teams', text: mobile ? 'Teams' : 'My teams', Icon: Shirt },
    { id: 'matchups', text: 'Matchups', Icon: Swords },
  ] as const;
  return <nav aria-label={mobile ? 'Mobile league navigation' : 'League navigation'} className={mobile ? 'mobile-nav' : 'desktop-nav'}>
    {links.map(({ id, text, Icon }) => <button key={id} type="button" aria-current={view === id ? 'page' : undefined}
      onClick={() => navigate(id)}>
      {mobile && <Icon size={20} strokeWidth={view === id ? 2.4 : 1.85} aria-hidden="true" />}
      {text}
    </button>)}
  </nav>;
}

interface HeaderProps extends NavProps {
  showGuide: () => void;
  openAccount?: () => void; openTools: () => void; status: string; pending: boolean; name?: string; identity: string; signOut?: () => void;
  leagueName?: string; demo?: boolean; showRehearsal?: () => void;
}

export function LeagueNavigation({ showGuide, openAccount, openTools, status, pending, identity, name, leagueName, demo, showRehearsal, signOut, ...nav }: HeaderProps) {
  const menu = useRef<HTMLDivElement>(null);
  const statusLabel = status === 'connected' ? pending ? 'Saving…' : 'Connected'
    : status === 'connecting' ? 'Connecting…' : status === 'reconnecting' ? 'Reconnecting…' : 'Offline';
  function openLog() {
    menu.current?.hidePopover();
    nav.navigate('updates');
  }
  return <>
    <header className="app-header">
      <div className="header-content" data-rehearsal={!!showRehearsal}>
        <button className="wordmark on-dark" type="button" onClick={() => nav.navigate('home')} aria-label="Howieszn league home"><Brand /></button>
        <Destinations {...nav} />
        <div className="header-tools">
          {showRehearsal && <button type="button" className="rh-tag" onClick={showRehearsal} aria-haspopup="dialog">
            <Whistle size={16} aria-hidden />Rehearsal<ChevronDown size={12} aria-hidden />
          </button>}
          {demo && <span className="demo-label">Demo</span>}
          <span className="connection" role="status" aria-label={statusLabel}>
            <span className={'connection-dot ' + status} />
            <span>{statusLabel}</span>
          </span>
          <button type="button" aria-label="What’s new" className="header-news" onClick={openLog} title="What’s new">
            <Newspaper size={18} aria-hidden="true" />
          </button>
          {name && 'showPopover' in HTMLElement.prototype && <>
            <button className="profile-toggle" aria-label={'Account for ' + identity} popoverTarget="league-account" type="button">
              <span className="user-avatar" title={identity}>{Array.from(name)[0]}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
            <div className="profile-menu" id="league-account" popover="auto" ref={menu}>
              <div><strong>{identity}</strong><span>{leagueName}</span></div>
              {openAccount && <button type="button" aria-haspopup="dialog" onClick={() => { menu.current?.hidePopover(); openAccount(); }}>
                <Fingerprint size={17} aria-hidden />Manager account
              </button>}
              {nav.commissioner && <button type="button" aria-haspopup="dialog" onClick={() => { menu.current?.hidePopover(); openTools(); }}>
                <SlidersHorizontal size={17} aria-hidden />Commissioner tools
              </button>}
              <button type="button" aria-haspopup="dialog" onClick={() => { menu.current?.hidePopover(); showGuide(); }}>
                <BookOpen size={17} aria-hidden />How to play
              </button>
              <button onClick={openLog} type="button"><Newspaper size={17} aria-hidden="true" />What’s new</button>
              {signOut && <button onClick={() => { menu.current?.hidePopover(); signOut(); }} type="button" disabled={pending}>
                <LogOut size={17} aria-hidden="true" />Sign out
              </button>}
            </div>
          </>}
        </div>
      </div>
    </header>
    <Destinations {...nav} mobile />
  </>;
}
