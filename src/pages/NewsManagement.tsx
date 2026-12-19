import { errorMessage } from '../lib/frontend-response';
import EventActionsMenu from '../components/EventActionsMenu';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../lib/auth';
import { newsRequest } from '../lib/news';
import type { NewsArticle, NewsResponse } from '../lib/news';
import { NewsReading } from '../components/NewsReading';
import NewsEditor from '../components/NewsEditor';
import NewsShare from '../components/NewsShare';
import HelpButton from '../components/HelpButton';
import '../CSS/NewsManagement_style.css';
import '../CSS/News_style.css';
export default function NewsManagement() {
  const auth = useAuth();
  return auth.session ? (
    <Workspace
      key={auth.session.csrfToken + ':' + (auth.administration?.authorization ?? '')}
      proof={auth.session.csrfToken}
    />
  ) : null;
}
function Workspace({ proof }: { proof: string }) {
  const [data, setData] = useState<NewsResponse | null>(null),
    [selected, setSelected] = useState<NewsArticle | null>(null),
    [editing, setEditing] = useState(false),
    [createKind, setCreateKind] = useState<'poll' | undefined>(),
    [sharing, setSharing] = useState(false),
    [pending, setPending] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [query, setQuery] = useState('');
  const live = useRef(true),
    readId = useRef(0),
    busy = useRef(false),
    operation = useRef<{ key: string; id: string } | null>(null);
  useEffect(() => {
    live.current = true;
    const c = new AbortController();
    void newsRequest('/api/manage/news', proof, undefined, c.signal)
      .then((d) => {
        if (live.current) {
          setData(d);
        }
      })
      .catch((error_: unknown) => {
        if (live.current && !c.signal.aborted) {
          setError(error_ instanceof Error ? error_.message : 'News management could not be loaded.');
        }
      });
    return () => {
      live.current = false;
      c.abort();
    };
  }, [proof]);
  async function open(id: string) {
    const generation = ++readId.current;
    setSelected(null);
    setLoading(true);
    setError('');
    try {
      const d = await newsRequest('/api/manage/news?id=' + id, proof);
      if (live.current && generation === readId.current) {
        setSelected(d.article ?? null);
      }
    } catch (error_) {
      if (live.current && generation === readId.current) {
        setError(errorMessage(error_, 'The result could not be confirmed.'));
      }
    } finally {
      if (live.current && generation === readId.current) {
        setLoading(false);
      }
    }
  }
  async function mutate<T extends { action: string }>(body: T) {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    try {
      const key = JSON.stringify(body);
      if (operation.current?.key !== key) {
        operation.current = { key, id: crypto.randomUUID() };
      }
      const result = await newsRequest('/api/manage/news', proof, {
        ...body,
        operationId: operation.current.id
      });
      operation.current = null;
      if (!live.current) {
        return;
      }
      setEditing(false);
      const catalogue = await newsRequest('/api/manage/news', proof);
      if (!live.current) {
        return;
      }
      setData(catalogue);
      if (body.action === 'delete') {
        setSelected(null);
      } else if (result.id) {
        await open(result.id);
      }
    } catch (error_) {
      if (live.current) {
        setError(errorMessage(error_, 'The result could not be confirmed.'));
      }
    } finally {
      busy.current = false;
      if (live.current) {
        setPending(false);
      }
    }
  }
  const permissions = data?.permissions ?? [],
    can = (p: string) => permissions.includes(p),
    items = data?.articles?.filter((a) => a.title.toLowerCase().includes(query.toLowerCase())) ?? [];
  return (
    <div className="news-management">
      <div className="news-management-heading">
        <div className="context-help-heading">
          <h2>News posts</h2>
          <HelpButton label="News publishing help" title="News publishing">
            <p>
              Drafts and unpublished posts are private to the editorial team. Original publication dates
              remain unchanged. Delete is permanent and restricted to Administrators. A News Editor can
              create, edit, publish and unpublish.
            </p>
          </HelpButton>
        </div>
        {(!data || can('news.create')) && (
          <EventActionsMenu
            label="Create…"
            menuLabel="Create content"
            disabled={pending || !can('news.create')}
            actions={(['News', 'Poll'] as const).map((label) => ({
              id: label,
              label,
              onSelect: () => {
                if (pending || !can('news.create')) {
                  return;
                }
                readId.current++;
                setLoading(false);
                setSelected(null);
                setError('');
                setCreateKind(label === 'Poll' ? 'poll' : undefined);
                setEditing(true);
              }
            }))}
          />
        )}
      </div>
      <label className="news-field news-search">
        Search posts
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {error && !editing && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading News…</p>}
      <div className="news-workspace">
        <div className="news-post-list">
          {items.map((a) => (
            <button
              type="submit"
              className={'panel news-post-choice' + (selected?.id === a.id ? ' is-selected' : '')}
              key={a.id}
              onClick={() => void open(a.id)}
              disabled={pending}
            >
              <strong>{a.title}</strong>
              {a.kind === 'poll' && <span>Poll · {a.poll?.closed ? 'Voting closed' : 'Open'}</span>}
              <span>
                {a.status === 'archived' ? 'Unpublished' : a.status === 'published' ? 'Published' : 'Draft'}
              </span>
            </button>
          ))}
          {data && !items.length && <p>No news posts yet.</p>}
          {data?.hasMore && <p>Showing the newest 200 posts.</p>}
        </div>
        <article className="panel news-preview" aria-busy={pending || loading}>
          {loading ? (
            <p role="status">Loading article…</p>
          ) : selected ? (
            <>
              <NewsReading article={selected} preview />
              <div className="news-actions">
                {can('news.update') && (
                  <button
                    type="submit"
                    className="button"
                    disabled={pending}
                    onClick={() => {
                      setError('');
                      setEditing(true);
                    }}
                  >
                    {selected.kind === 'poll' ? 'Edit poll' : 'Edit article'}
                  </button>
                )}
                {selected.status !== 'published' && can('news.publish') && (
                  <button
                    type="submit"
                    className="button button-secondary"
                    disabled={pending}
                    onClick={() =>
                      void mutate({ action: 'publish', id: selected.id, revision: selected.revision })
                    }
                  >
                    Publish
                  </button>
                )}
                {selected.status === 'published' && (
                  <>
                    {selected.kind === 'poll' && can('news.publish') && (
                      <button
                        type="submit"
                        className="button button-secondary"
                        disabled={pending}
                        onClick={() =>
                          void mutate({
                            action: selected.poll?.closed ? 'reopen-poll' : 'close-poll',
                            id: selected.id,
                            revision: selected.revision
                          })
                        }
                      >
                        {selected.poll?.closed ? 'Reopen voting' : 'Close voting'}
                      </button>
                    )}
                    {can('news.archive') && (
                      <button
                        type="submit"
                        className="button button-secondary"
                        disabled={pending}
                        onClick={() =>
                          void mutate({ action: 'unpublish', id: selected.id, revision: selected.revision })
                        }
                      >
                        Unpublish
                      </button>
                    )}
                    <Link className="button button-secondary" to={'/news/' + selected.slug}>
                      View public page
                    </Link>
                    <button
                      type="submit"
                      className="button button-secondary"
                      disabled={pending}
                      onClick={() => setSharing(true)}
                    >
                      Share announcement
                    </button>
                  </>
                )}
                {data?.administrator && (
                  <DeleteButton
                    article={selected}
                    pending={pending}
                    onDelete={() =>
                      void mutate({
                        action: 'delete',
                        id: selected.id,
                        revision: selected.revision,
                        confirmation: selected.title
                      })
                    }
                  />
                )}
              </div>
            </>
          ) : (
            <p>Select a post or create your first announcement.</p>
          )}
        </article>
      </div>
      {editing && (
        <NewsEditor
          article={selected}
          commentsAvailable={data?.commentsAvailable === true}
          kind={selected ? selected.kind : createKind}
          pending={pending}
          message={error}
          onClose={() => {
            if (!pending) {
              setEditing(false);
              setError('');
            }
          }}
          onSave={(title, content, language, commentsOpen, poll) =>
            void mutate(
              selected
                ? {
                    action: 'update',
                    id: selected.id,
                    revision: selected.revision,
                    title,
                    content,
                    language,
                    ...(data?.commentsAvailable &&
                      commentsOpen !== selected.commentsOpen && {
                        commentsOpen,
                        commentsRevision: selected.commentsRevision
                      }),
                    ...(poll && { poll })
                  }
                : {
                    action: 'create',
                    title,
                    content,
                    language,
                    ...(data?.commentsAvailable && { commentsOpen }),
                    ...(poll && { poll })
                  }
            )
          }
        />
      )}
      {sharing && selected?.status === 'published' && (
        <NewsShare article={selected} onClose={() => setSharing(false)} />
      )}
    </div>
  );
}
function DeleteButton({
  article,
  pending,
  onDelete
}: {
  article: NewsArticle;
  pending: boolean;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false),
    [confirmation, setConfirmation] = useState(''),
    dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) {
      dialog.current?.showModal();
    }
  }, [open]);
  return (
    <>
      <button
        type="submit"
        className="button button-secondary role-danger"
        disabled={pending}
        onClick={() => {
          setConfirmation('');
          setOpen(true);
        }}
      >
        Delete
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="role-wizard news-share-dialog"
          aria-labelledby="news-delete-heading"
          onCancel={() => setOpen(false)}
        >
          <h2 id="news-delete-heading">Delete article permanently?</h2>
          <p>
            Public links will stop working. This cannot be undone.
            {article.kind === 'poll' ? ' All poll choices and votes will also be removed.' : ''}
          </p>
          <label className="news-field">
            Type the article title
            <input autoFocus value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
          </label>
          <div className="news-actions">
            <button type="submit" className="button button-secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className="button role-danger"
              disabled={pending || confirmation !== article.title}
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
            >
              Permanently delete
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
