import { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '../../../environments/environment';

export const API_URL_STORAGE_KEY = 'khetibadi-api-url';
const PRODUCTION_API_URL = 'https://khetibadi-backend.vercel.app/graphql';
const LEGACY_RENDER_DOMAIN = /onrender[.]com/i;

export function migrateLegacyGraphqlEndpoint(): void {
  const savedEndpoint = localStorage.getItem(API_URL_STORAGE_KEY);
  if (savedEndpoint && LEGACY_RENDER_DOMAIN.test(savedEndpoint)) {
    localStorage.setItem(API_URL_STORAGE_KEY, PRODUCTION_API_URL);
  }
}

export const graphqlEndpointInterceptor: HttpInterceptorFn = (request, next) => {
  const queryIndex = request.url.indexOf('?');
  const path = queryIndex === -1 ? request.url : request.url.slice(0, queryIndex);
  const query = queryIndex === -1 ? '' : request.url.slice(queryIndex + 1);

  if (path !== '/graphql') {
    return next(request);
  }

  const rawEndpoint = localStorage.getItem(API_URL_STORAGE_KEY)?.trim() || environment.graphqlUrl;
  const endpoint = rawEndpoint.replace(/\/+$/, '');
  const separator = endpoint.includes('?') ? '&' : '?';

  return next(request.clone({
    url: query ? `${endpoint}${separator}${query}` : endpoint,
  }));
};