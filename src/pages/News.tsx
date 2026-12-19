import { useSearchParams } from 'react-router';
import { useState } from 'react';
import { NewsCards } from '../components/NewsReading';
import { useNews } from '../lib/news';
import '../CSS/News_style.css';
export default function News() {
  const [params] = useSearchParams(),
    polls = params.get('polls') === 'open',
    [pagination, setPagination] = useState({ polls, page: 0 }),
    page = pagination.polls === polls ? pagination.page : 0;
  if (pagination.polls !== polls) {
    setPagination({ polls, page: 0 });
  }
  const state = useNews('/api/news?limit=12&offset=' + page * 12 + (polls ? '&polls=open' : ''));
  return (
    <section className="page-section news-page">
      <h1>{polls ? 'Open polls' : 'News'}</h1>
      <p>Announcements, polls and practical updates from your LAN Party crew.</p>
      {state.loading ? (
        <p role="status">Loading news…</p>
      ) : state.error ? (
        <p role="alert">{state.error}</p>
      ) : state.data?.articles?.length ? (
        <NewsCards articles={state.data.articles} />
      ) : (
        <p>
          {polls
            ? 'No open polls right now. Check back soon.'
            : 'No announcements published yet. Check back soon.'}
        </p>
      )}
      <div className="news-pagination">
        {page > 0 && (
          <button
            type="submit"
            className="button button-secondary"
            onClick={() => setPagination({ polls, page: page - 1 })}
          >
            Newer posts
          </button>
        )}
        {state.data?.hasMore && (
          <button
            type="submit"
            className="button button-secondary"
            onClick={() => setPagination({ polls, page: page + 1 })}
          >
            Older posts
          </button>
        )}
      </div>
    </section>
  );
}
