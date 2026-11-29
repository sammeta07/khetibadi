import { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '../../../environments/environment';

const API_URL_STORAGE_KEY = 'khetibadi-api-url';

export const graphqlEndpointInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.url !== '/graphql') {
    return next(request);
  }
  const endpoint = localStorage.getItem(API_URL_STORAGE_KEY) || environment.graphqlApiUrl;
  return next(request.clone({ url: endpoint }));
};
