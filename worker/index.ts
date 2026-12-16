import {polls} from './polls';
import {displayCase} from './achievements';
import {news} from './news';
import {newsReactions} from './news-reactions';
import {newsComments} from './news-comments';
import {purgeNewsComments} from './news-comment-data';
import {newsPage} from './news-page';
import {accountProfile} from './auth/profile';
import {eventReview} from './event-review';
import {eventFinance} from './event-finance';
import {feedback} from './feedback';
import {eventRegistration} from './event-registration';
import {registrationReady} from './event-registration-data';
import {deliverPendingRegistrationNotifications} from './event-registration-mail';
import {publicEvents} from './public-events';
import {eventPage} from './event-page';
import {productionBuild} from './auth/production';
import {purgeFeedback,feedbackReady} from './feedback-data';
import { manage } from './manage';
import { lifecycleHttp } from './auth/lifecycle-http';
import { registerAccount } from './auth/registration';
import { authentication } from './auth/http';
import type { AuthenticationEnvironment } from './auth/http';
import { verification } from './auth/verification';
import { passwordRecovery } from './auth/recovery';
import {accountSecurity} from './auth/account-security';
import {mfaAuthentication} from './auth/mfa-http';
import {purgeUserActivity} from './auth/user-activity';
import {pageResponse, sitePage} from './site-page';
import {hostedProd} from './auth/production';

interface Env extends AuthenticationEnvironment {
  ASSETS: Fetcher;
  DB: D1Database;
}

export default {
  async scheduled(_event:ScheduledController,env:Env,ctx:ExecutionContext) {
    if((env.AUTH_ENVIRONMENT==='dev'||env.AUTH_ENVIRONMENT==='prod'&&productionBuild()&&env.EVENTS_MODE==='enabled')&&await registrationReady(env.DB)){ctx.waitUntil(deliverPendingRegistrationNotifications(env));}
    if((env.AUTH_ENVIRONMENT==='dev'||env.AUTH_ENVIRONMENT==='prod'&&productionBuild())&&await feedbackReady(env.DB)){ctx.waitUntil(purgeFeedback(env.DB,20));}
    if(env.AUTH_ENVIRONMENT==='dev'||env.AUTH_ENVIRONMENT==='prod'&&productionBuild()){ctx.waitUntil(purgeNewsComments(env.DB));}
    if(['dev','prod'].includes(env.AUTH_ENVIRONMENT??'')&&env.AUTH_LIFECYCLE_ADMIN_MODE==='enabled'){ctx.waitUntil(purgeUserActivity(env.DB));}
  },
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    if(pathname.startsWith('/api/polls/')){return polls(request,env);}
    if(pathname.startsWith('/api/news-reactions/')){return newsReactions(request,env);}
    if(pathname.startsWith('/api/news-comments/')){return newsComments(request,env);}
    if(pathname==='/api/news'||pathname.startsWith('/api/news/')||pathname==='/api/manage/news'){return news(request,env);}
    if(pathname==='/api/auth/display-case'){return displayCase(request,env);}
    if(pathname==='/api/auth/profile'){return accountProfile(request,env);}
    if(pathname.startsWith('/api/event-finance/')){return eventFinance(request,env);}
    if(pathname.startsWith('/api/event-review/')){return eventReview(request,env);}
    if(pathname.startsWith('/api/event-registration/')||pathname.startsWith('/api/event-participants/')){return eventRegistration(request,env,ctx);}
    if(pathname.startsWith('/news/')&&pathname!=='/news/'){const page=await newsPage(request,env);if(page){return pageResponse(request,page,hostedProd(request,env));}}
    if(pathname.startsWith('/events/')&&pathname!=='/events/'){const page=await eventPage(request,env);if(page){return pageResponse(request,page,hostedProd(request,env)&&!/^\/events\/[^/]+\/registration\/?$/.test(pathname));}}
    if(pathname==='/api/events'||pathname.startsWith('/api/events/')){return publicEvents(request,env);}
    if(pathname.startsWith('/api/feedback/')||pathname==='/api/manage/feedback'||pathname.startsWith('/api/manage/feedback/')){return feedback(request,env,ctx);}
    if(pathname.startsWith('/api/manage/')){return manage(request,env,ctx);}
    if(pathname.startsWith('/api/auth/lifecycle/')){return lifecycleHttp(request,env);}
    if(pathname.startsWith('/api/auth/mfa/')){return mfaAuthentication(request,env);}
    if (pathname.startsWith('/api/auth/security/')) {return accountSecurity(request,env);}

    if (pathname === '/api/auth/register') {return registerAccount(request, env);}
    if (['/api/auth/login', '/api/auth/session', '/api/auth/logout'].includes(pathname)) {return authentication(request, env);}
    if (['/api/auth/verify-email', '/api/auth/resend-verification', '/api/auth/local-mail'].includes(pathname)) {return verification(request, env);}
    if (['/api/auth/forgot-password', '/api/auth/reset-password'].includes(pathname)) {return passwordRecovery(request, env);}

    if (pathname === '/api/health') {
      if (request.method !== 'GET') {
        return Response.json(
          { error: 'Method not allowed' },
          { status: 405, headers: { Allow: 'GET' } },
        );
      }

      // Liveness only: deliberately independent of database availability.
      return Response.json({ status: 'ok' });
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return Response.json({ error: 'Not found' }, { status: 404 });
    }

    return sitePage(request,env);
  },
} satisfies ExportedHandler<Env>;
