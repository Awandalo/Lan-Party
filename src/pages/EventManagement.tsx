import { euro } from '../lib/currency';
import FinishEventWizard from '../components/FinishEventWizard';
import EventFinance from '../components/EventFinance';
import EventOverviewActions from '../components/EventOverviewActions';
import EventSections from '../components/EventSections';
import EventParticipants from '../components/EventParticipants';
import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { eventStatus } from '../lib/event-management';
import type { EventCatalogue, ManagedEvent } from '../lib/event-management';
import { useEventManagement } from '../lib/use-event-management';
import EventLifecycleDialog from '../components/EventLifecycleDialog';
import EventEditor from '../components/EventEditor';
import DeleteEventDialog from '../components/DeleteEventDialog';
import EventDescription from '../components/EventDescription';
import { locationDirections } from '../lib/locations';
import '../CSS/Roles_style.css';
import '../CSS/EventManagement_style.css';

type EditingEvent = Pick<EventCatalogue, 'templates' | 'achievementsAvailable'> & {
  row: ManagedEvent | null;
  duplicate: boolean;
};

export default function EventManagement() {
  const { session, status, administration } = useAuth();
  if (
    !session ||
    status !== 'ready' ||
    administration?.status !== 'ready' ||
    !administration.sections.includes('events')
  ) {
    return null;
  }
  // A draft belongs to this signed-in account and its current grants.
  const owner = JSON.stringify([
    session.account.userId,
    session.csrfToken,
    administration.authorization,
    administration.sections
  ]);
  return <EventManagementWorkspace key={owner} />;
}

function EventManagementWorkspace() {
  const [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState('all'),
    [selected, setSelected] = useState<string | null>(null),
    [editing, setEditing] = useState<EditingEvent | null>(null);
  const [lifecycle, setLifecycle] = useState<{
    row: ManagedEvent;
    action: 'publish' | 'unpublish' | 'cancel';
  } | null>(null);
  const [section, setSection] = useState<'overview' | 'participants' | 'finance'>('overview');
  const [finishing, setFinishing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ManagedEvent | null>(null);
  const { read, row, invalidate, mutation, participants, finance } = useEventManagement(
    status,
    query,
    selected
  );
  const directions = row?.venue ? locationDirections(row.venue) : null;
  if (read.accessDenied && (editing || deleting || lifecycle || finishing)) {
    setEditing(null);
    setDeleting(null);
    setLifecycle(null);
    setFinishing(null);
  }
  function edit(row: ManagedEvent | null, duplicate = false) {
    if (read.data) {
      setEditing({
        row,
        duplicate,
        templates: read.data.templates,
        achievementsAvailable: read.data.achievementsAvailable
      });
    }
  }
  async function save(body: object) {
    if (read.data && !read.loading && (await mutation.save(body))) {
      setEditing(null);
    }
  }
  async function deleteEvent(confirmation: string) {
    if (
      deleting &&
      (await mutation.save({ action: 'delete', id: deleting.id, revision: deleting.revision, confirmation }))
    ) {
      setDeleting(null);
      setSelected(null);
    }
  }
  async function toggleRegistration() {
    if (row) {
      await mutation.save(
        { action: row.registrationStatus === 'open' ? 'close' : 'open', revision: row.revision },
        row.id
      );
    }
  }
  return (
    <div className="event-management">
      <div className="event-heading">
        <p>
          Prepare events, review their public details, and publish when ready. Manage registration from
          Participants or the Actions menu.
        </p>
        {read.data?.canCreate && (
          <button type="submit" className="button" onClick={() => edit(null)}>
            Create event
          </button>
        )}
      </div>
      <form
        className="panel event-search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search.trim());
          read.reload();
        }}
      >
        <label>
          Search events
          <input maxLength={80} value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {['all', 'draft', 'published', 'unpublished', 'archived', 'cancelled'].map((s) => (
              <option key={s} value={s}>
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button">
          Search
        </button>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => {
            setQuery('');
            setSearch('');
            setStatus('all');
            read.reload();
          }}
        >
          Clear
        </button>
      </form>
      <p className="event-search-feedback" role="status">
        {read.loading
          ? read.data
            ? 'Updating events…'
            : 'Loading events…'
          : read.message || mutation.message}
      </p>
      {(read.message || mutation.message) && (
        <button type="submit" className="button" onClick={read.reload}>
          Check again
        </button>
      )}
      {read.data && (
        <div className="event-layout" aria-busy={read.loading}>
          <div className="event-list">
            {read.data.events.map((e) => (
              <button
                type="submit"
                key={e.id}
                className={'panel event-card' + (selected === e.id ? ' selected' : '')}
                aria-pressed={selected === e.id}
                onClick={() => {
                  setSelected(e.id);
                  setSection('overview');
                }}
              >
                <strong>{e.title}</strong>
                <span>
                  {eventStatus(e)} · {e.days.map((d) => d.date).join(', ') || 'No attendance days'}
                </span>
                {e.revision === null && <span>Legacy record — review needed</span>}
              </button>
            ))}
            {!read.data.events.length && <p>No events match these filters.</p>}
          </div>
          {row && (
            <article className="panel event-preview">
              <img src="/lan-hall.jpg" alt="" className="event-default-cover" />
              <h2>{row.title}</h2>
              <p>
                {eventStatus(row)} · Registration {row.registrationStatus}
              </p>
              {row.startsAt !== null && row.endsAt !== null && (
                <p>
                  {new Date(row.startsAt * 1000).toLocaleString('en-GB', { timeZone: 'Europe/Amsterdam' })}
                  {' — '}
                  {new Date(row.endsAt * 1000).toLocaleString('en-GB', { timeZone: 'Europe/Amsterdam' })}
                  {' (Netherlands time)'}
                </p>
              )}
              {!!row.finalized && (
                <p className="review-note">
                  Event permanently finalized. Attendance and financial inputs are locked.
                </p>
              )}
              {read.data.achievementsAvailable && section === 'overview' && (
                <p>Achievements: {row.achievementsEnabled ? 'Qualifying event' : 'Excluded'}</p>
              )}
              <EventSections
                selected={section}
                onSelect={read.data.canManageRegistrations ? setSection : undefined}
              />
              {section === 'finance' && read.data.canManageRegistrations ? (
                <EventFinance
                  key={row.id}
                  id={row.id}
                  title={row.title}
                  revision={row.revision}
                  {...finance}
                  onChange={invalidate}
                />
              ) : section === 'participants' && read.data.canManageRegistrations ? (
                <EventParticipants
                  key={row.id}
                  id={row.id}
                  minimumParticipants={row.minimumParticipants ?? 0}
                  revision={row.revision}
                  {...participants}
                  onChange={invalidate}
                />
              ) : (
                <>
                  <EventDescription source={row.description} />
                  <h3>Attendance days</h3>
                  <ul>
                    {row.days.map((d) => (
                      <li key={d.date}>
                        {d.date}: {row.capacity ?? 'not set'} places
                      </li>
                    ))}
                  </ul>
                  {row.venue && (
                    <>
                      <h3>{row.venue.name}</h3>
                      <p>
                        {[row.venue.addressLine, row.venue.postalCode, row.venue.city, row.venue.countryCode]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                      <p className="event-instructions">{row.venue.instructions}</p>
                      {directions && (
                        <a href={directions} target="_blank" rel="noreferrer">
                          Directions in Google Maps ↗
                        </a>
                      )}
                      <p>
                        Venue rental {euro(row.rentalCents ?? 0)}
                        {' · Minimum participants: '}
                        {row.minimumParticipants} · Member-invited guests: up to {row.maxGuests}
                      </p>
                    </>
                  )}
                  {row.revision === null ? (
                    <p>
                      This legacy event is preserved. Its venue and attendance settings need review before
                      management can be enabled.
                    </p>
                  ) : (
                    <EventOverviewActions
                      row={row}
                      access={read.data}
                      onDelete={() => setDeleting(row)}
                      onDuplicate={() => edit(row, true)}
                      onEdit={() => edit(row)}
                      onLifecycle={(action) => setLifecycle({ row, action })}
                      onRegistration={() => void toggleRegistration()}
                      onFinish={() => setFinishing(row.id)}
                      pending={mutation.pending}
                    />
                  )}
                </>
              )}
            </article>
          )}
        </div>
      )}
      {finishing && row && row.id === finishing && read.data?.canManageRegistrations && (
        <FinishEventWizard
          id={row.id}
          title={row.title}
          revision={row.revision}
          onChange={invalidate}
          onClose={() => setFinishing(null)}
          onFinished={() => {
            setFinishing(null);
            setSection('finance');
            invalidate();
          }}
        />
      )}
      {editing && !read.accessDenied && (
        <EventEditor
          key={(editing.row?.id ?? 'new') + String(editing.duplicate)}
          row={editing.row}
          duplicate={editing.duplicate}
          templates={read.data?.templates ?? editing.templates}
          achievementsAvailable={(read.data ?? editing).achievementsAvailable}
          pending={mutation.pending}
          message={mutation.message}
          onSave={save}
          onCancel={() => {
            if (!mutation.pending) {
              setEditing(null);
            }
          }}
          refresh={
            read.loading || !read.data
              ? { loading: read.loading, message: read.message, onRetry: read.reload }
              : undefined
          }
        />
      )}
      {lifecycle && (
        <EventLifecycleDialog
          {...lifecycle}
          pending={mutation.pending}
          message={mutation.message}
          onClose={() => {
            if (!mutation.pending) {
              setLifecycle(null);
            }
          }}
          onSave={async (confirmation, acknowledgeArchivedTemplate) => {
            if (
              await mutation.save({
                action: lifecycle.action,
                id: lifecycle.row.id,
                revision: lifecycle.row.revision,
                confirmation,
                acknowledgeArchivedTemplate
              })
            ) {
              setLifecycle(null);
            }
          }}
        />
      )}
      {deleting && read.data?.canDelete && (
        <DeleteEventDialog
          row={deleting}
          pending={mutation.pending}
          message={mutation.message}
          onDelete={deleteEvent}
          onClose={() => {
            if (!mutation.pending) {
              setDeleting(null);
            }
          }}
        />
      )}
    </div>
  );
}
