import { errorMessage } from '../lib/frontend-response';
import MemberEventBill from './MemberEventBill';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../lib/auth';
import { registrationRequest } from '../lib/event-registration-api';
import type { RegistrationData } from '../lib/event-registration-api';
import type { RegistrationDraft } from '../lib/event-registration';
import { registrationDate, registrationDayHours } from '../lib/event-registration';
import { eventLocalTime } from '../lib/event-time';
import EventRegistrationWizard from './EventRegistrationWizard';
import RegistrationCrew from './RegistrationCrew';
import RegistrationSummary from './RegistrationSummary';
import '../CSS/EventRegistration_style.css';
const images =
  import.meta.env.DEV ||
  import.meta.env.VITE_AUTH_MODE === 'hosted-dev' ||
  import.meta.env.VITE_AUTH_MODE === 'hosted-prod'
    ? import.meta.glob<string>('../../worker/tests/fixtures/lan-art/*.png', {
        eager: true,
        query: '?url',
        import: 'default'
      })
    : {};
export default function EventRegistration({
  id,
  onChange,
  view,
  selectedDay,
  onShowRegistration
}: {
  id: string;
  onChange: () => void;
  view: 'details' | 'registration';
  selectedDay: string | null;
  onShowRegistration: (day?: string) => void;
}) {
  const auth = useAuth(),
    proof = auth.status === 'ready' ? auth.session?.csrfToken : undefined,
    context = id + ':' + proof;
  const live = useRef(context);
  useLayoutEffect(() => {
    live.current = context;
  }, [context]);
  const [state, setState] = useState<{ context: string; data: RegistrationData } | null>(null),
    [retry, setRetry] = useState(0),
    [message, setMessage] = useState(''),
    [editing, setEditing] = useState(false),
    [pending, setPending] = useState(false),
    [confirm, setConfirm] = useState(false);
  const readKey = JSON.stringify([context, retry]),
    [previousRead, setPreviousRead] = useState(readKey);
  if (previousRead !== readKey) {
    setPreviousRead(readKey);
    setMessage('');
  }
  const [selection, setSelection] = useState<{ context: string; days: Array<string> }>({ context, days: [] });
  const selectedDays = selection.context === context ? selection.days : [];
  const [art] = useState(() => Array.from({ length: 31 }, () => 1 + Math.floor(Math.random() * 10)));
  const data = state?.context === context ? state.data : null;
  useEffect(() => {
    if (!proof) {
      return;
    }
    const controller = new AbortController();
    registrationRequest(id, proof, false, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setState({ context, data });
          setMessage('');
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setMessage(error instanceof Error ? error.message : 'Registration could not be loaded.');
        }
      });
    return () => controller.abort();
  }, [context, id, proof, retry]);
  async function save(body: object) {
    if (!proof || !data || pending) {
      return;
    }
    const captured = context;
    setPending(true);
    setMessage('');
    try {
      await registrationRequest(id, proof, false, { ...body, revision: data.revision });
      if (live.current !== captured) {
        return;
      }
      setEditing(false);
      setConfirm(false);
      setSelection({ context, days: [] });
      setState(null);
      setRetry((n) => n + 1);
      onShowRegistration();
      onChange();
    } catch (error) {
      if (live.current === captured) {
        setMessage(errorMessage(error, 'The result could not be confirmed.'));
      }
    } finally {
      setPending(false);
    }
  }
  if (!proof) {
    return (
      <section className="event-details-section">
        <h2>Join this LAN</h2>
        <p>
          <Link to="/login">Log in</Link> to register and see who is coming.
        </p>
      </section>
    );
  }
  if (!data || !auth.session) {
    return (
      <section className="event-details-section">
        <h2>Your registration</h2>
        <p role="status">{message || 'Loading registration…'}</p>
        {message && (
          <button type="submit" className="button button-secondary" onClick={() => setRetry((n) => n + 1)}>
            Check again
          </button>
        )}
      </section>
    );
  }
  const own = data.own?.active ? data.own : null,
    memberId = auth.session.account.userId,
    day = data.days.some((d) => d.date === selectedDay) ? selectedDay : null;
  const confirmed =
    own?.days.filter((date) =>
      own.places.some((p) => p.personId === memberId && p.day === date && p.status === 'confirmed')
    ).length ?? 0;
  const savedHeading =
    own && confirmed === own.days.length
      ? 'Registration confirmed'
      : confirmed
        ? 'Partly confirmed'
        : 'On the waitlist';
  function toggleDay(date: string) {
    if (!data) {
      return;
    }
    setSelection({
      context,
      days: selectedDays.includes(date)
        ? selectedDays.filter((d) => d !== date)
        : data.days.map((d) => d.date).filter((d) => d === date || selectedDays.includes(d))
    });
  }
  return (
    <div className="event-registration">
      {view === 'details' && (
        <>
          <section className="registration-availability">
            <h2>{own ? 'Your LAN weekend' : 'Choose your LAN days'}</h2>
            {!own && data.open && (
              <p>Pick your days here, or choose them when you register. You can change them in step 1.</p>
            )}
            <div className="registration-day-cards">
              {data.days.map((d, i) => (
                <article
                  key={d.date}
                  className={
                    'registration-day-card' + (!own && selectedDays.includes(d.date) ? ' selected' : '')
                  }
                >
                  {!own && data.open && (
                    <button
                      type="button"
                      className="registration-day-filter"
                      aria-label={'Select attendance on ' + registrationDate(d.date)}
                      aria-pressed={selectedDays.includes(d.date)}
                      onClick={() => toggleDay(d.date)}
                    />
                  )}{' '}
                  <div className="registration-calendar" aria-hidden="true">
                    <span>
                      {new Date(d.date + 'T12:00Z').toLocaleString('en-GB', {
                        month: 'short',
                        timeZone: 'UTC'
                      })}
                    </span>
                    <strong>{d.date.slice(8)}</strong>
                    <small>{d.date.slice(0, 4)}</small>
                  </div>
                  <div className="registration-day-info">
                    <h3>{registrationDate(d.date)}</h3>
                    <p className="registration-day-hours">
                      {registrationDayHours(
                        i,
                        data.days.length,
                        eventLocalTime(data.startsAt).slice(11),
                        eventLocalTime(data.endsAt).slice(11)
                      )}{' '}
                      <span>Netherlands time</span>
                    </p>
                    <span className="registration-spots">
                      {d.capacity - d.confirmed
                        ? `${d.capacity - d.confirmed} ${d.capacity - d.confirmed === 1 ? 'place' : 'places'} available`
                        : 'Full · waitlist'}
                    </span>
                    <p>
                      {d.confirmed} / {d.capacity} places filled
                    </p>
                  </div>
                  <img
                    className="registration-day-art"
                    alt=""
                    loading="lazy"
                    src={
                      images[
                        '../../worker/tests/fixtures/lan-art/lan-' + String(art[i]).padStart(2, '0') + '.png'
                      ]
                    }
                  />
                </article>
              ))}
            </div>
          </section>
          <div className={'registration-entry' + (own ? ' registration-saved-banner' : '')}>
            {own && (
              <>
                <h2>{savedHeading}</h2>
                <p>
                  {confirmed} of {own.days.length} selected days confirmed. Your registration is saved.
                </p>
                {data.open && (
                  <button type="submit" className="button" onClick={() => setEditing(true)}>
                    Edit registration
                  </button>
                )}
              </>
            )}
            <p>
              Registration {data.open ? 'open' : 'closed'}
              {' · '}
              {own
                ? 'Your places are saved. Review your registration and the crew on the next page.'
                : 'Choose your days and join the crew.'}
            </p>
            {!own && data.open ? (
              <button type="submit" className="button" onClick={() => setEditing(true)}>
                Register for event
              </button>
            ) : (
              <button type="submit" className="button button-secondary" onClick={() => onShowRegistration()}>
                View registration &amp; crew →
              </button>
            )}
          </div>
        </>
      )}
      {view === 'registration' && (
        <>
          <section className="event-details-section">
            <h2>Your registration</h2>
            <p role="status">{message}</p>
            {own ? (
              <>
                <RegistrationSummary
                  people={[{ id: memberId, name: 'You', days: own.days }, ...own.guests]}
                  places={own.places}
                />
                {data.open ? (
                  <>
                    <div className="registration-own-actions">
                      <button
                        type="submit"
                        className="button"
                        disabled={pending}
                        onClick={() => setEditing(true)}
                      >
                        Edit registration
                      </button>{' '}
                      <button
                        type="submit"
                        className="button button-secondary"
                        disabled={pending}
                        onClick={() => setConfirm(true)}
                      >
                        Cancel whole registration
                      </button>
                    </div>
                    {confirm && (
                      <div className="panel">
                        <p>Cancel your places and all guests? Queue positions will be lost.</p>
                        <button
                          type="submit"
                          className="button button-secondary"
                          disabled={pending}
                          onClick={() => void save({ action: 'cancel' })}
                        >
                          Confirm cancellation
                        </button>{' '}
                        <button
                          type="submit"
                          className="button button-secondary"
                          disabled={pending}
                          onClick={() => setConfirm(false)}
                        >
                          Keep registration
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <p>Registration is view-only. Contact the organizer for changes.</p>
                )}
              </>
            ) : data.open ? (
              <button type="submit" className="button" onClick={() => setEditing(true)}>
                Register for event
              </button>
            ) : (
              <p>Registration is closed{data.ended ? ' because the event has ended' : ''}.</p>
            )}
          </section>

          <MemberEventBill id={id} />
          <RegistrationCrew
            members={data.crew}
            counts={data.crewCounts}
            day={day}
            onReset={() => onShowRegistration()}
            filters={
              <nav className="registration-crew-filters" aria-label="Filter crew by attendance day">
                <button
                  type="submit"
                  className="button button-secondary"
                  aria-pressed={!day}
                  onClick={() => onShowRegistration()}
                >
                  All days
                </button>
                {data.days.map((d) => (
                  <button
                    type="submit"
                    key={d.date}
                    className="button button-secondary"
                    aria-pressed={day === d.date}
                    onClick={() => onShowRegistration(d.date)}
                  >
                    {registrationDate(d.date)}
                  </button>
                ))}
              </nav>
            }
          />
        </>
      )}
      {editing && (
        <EventRegistrationWizard
          key={context}
          days={data.days.map((d) => d.date)}
          maxGuests={data.maxGuests}
          initial={own ?? { days: selectedDays, guests: [] }}
          pending={pending}
          message={message}
          onSave={(draft: RegistrationDraft) => void save({ action: 'save', draft })}
          onCancel={() => {
            if (!pending) {
              setEditing(false);
            }
          }}
        />
      )}
    </div>
  );
}
