import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

export const apiErrorInterceptor: HttpInterceptorFn = (request, next) =>
  next(request).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => error);
      }

      console.error('GraphQL API request failed.', {
        url: request.url,
        status: error.status,
        message: error.message,
      });
      const message = error.status === 0
        ? `Cannot reach the API at ${request.url}. Check that the backend is running and CORS allows this app.`
        : `API request failed with status ${error.status}.`;
      return throwError(() => new Error(message));
    }),
  );
