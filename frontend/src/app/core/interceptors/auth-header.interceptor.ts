import { HttpInterceptorFn } from '@angular/common/http';

const ACCESS_TOKEN_STORAGE_KEY = 'auth_token';

export const authHeaderInterceptor: HttpInterceptorFn = (request, next) => {
  const token = (
    sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY) ??
    localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)
  )?.trim();

  if (!token || request.url.split('?')[0] !== '/graphql') {
    return next(request);
  }

  return next(request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};