import {
  ApplicationConfig,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { apiErrorInterceptor } from './core/interceptors/api-error.interceptor';
import { authHeaderInterceptor } from './core/interceptors/auth-header.interceptor';
import {
  graphqlEndpointInterceptor,
  migrateLegacyGraphqlEndpoint,
} from './core/interceptors/graphql-endpoint.interceptor';
import { appRoutes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideAppInitializer(() => migrateLegacyGraphqlEndpoint()),
    provideHttpClient(withInterceptors([
      authHeaderInterceptor,
      graphqlEndpointInterceptor,
      apiErrorInterceptor,
    ])),
    provideRouter(appRoutes),
  ],
};
