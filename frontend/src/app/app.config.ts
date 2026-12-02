import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { apiErrorInterceptor } from './core/interceptors/api-error.interceptor';
import { authHeaderInterceptor } from './core/interceptors/auth-header.interceptor';
import {
  graphqlEndpointInterceptor,
  migrateLegacyGraphqlEndpoint,
} from './core/interceptors/graphql-endpoint.interceptor';
import { LoginService } from './features/auth/login/login.service';
import { appRoutes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideAppInitializer(() => {
      migrateLegacyGraphqlEndpoint();
      if (Capacitor.isNativePlatform()) {
        return;
      }

      return inject(LoginService)
        .initializeGoogleAuth()
        .catch((error: unknown) => {
          console.warn('Could not initialize Google sign-in.', error);
        });
    }),
    provideHttpClient(withInterceptors([
      authHeaderInterceptor,
      graphqlEndpointInterceptor,
      apiErrorInterceptor,
    ])),
    provideRouter(appRoutes),
  ],
};
