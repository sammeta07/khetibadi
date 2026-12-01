import { HttpContextToken, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { NotificationService } from '../notifications/notification.service';

export const SILENT_API_ERRORS = new HttpContextToken<boolean>(() => false);

export const apiErrorInterceptor: HttpInterceptorFn = (request, next) => {
  const notifications = inject(NotificationService);
  return next(request).pipe(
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
      if (!request.context.get(SILENT_API_ERRORS)) {
        notifications.error(message);
      }
      return throwError(() => new Error(message));
    }),
  );
};
