import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { apiErrorInterceptor } from '../interceptors/api-error.interceptor';
import { authHeaderInterceptor } from '../interceptors/auth-header.interceptor';
import { graphqlEndpointInterceptor } from '../interceptors/graphql-endpoint.interceptor';
import { AuthStateService } from '../auth/auth-state.service';
import { NotificationService } from '../notifications/notification.service';
import { GraphqlService } from './graphql.service';

describe('GraphqlService', () => {
  let service: GraphqlService;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem('khetibadi-api-url');
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([
          authHeaderInterceptor,
          graphqlEndpointInterceptor,
          apiErrorInterceptor,
        ])),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(GraphqlService);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.removeItem('khetibadi-api-url');
  });

  it('sends GraphQL requests to the configured default backend endpoint', async () => {
    const response = service.request<{ status: string }>('query { status }');
    const request = httpTesting.expectOne('http://localhost:4000/graphql');

    expect(request.request.method).toBe('POST');
    expect(request.request.body.query).toBe('query { status }');
    request.flush({ data: { status: 'ok' } });

    await expect(response).resolves.toEqual({ status: 'ok' });
  });

  it('uses the saved API URL override', async () => {
    service.saveEndpoint('https://api.example.test/graphql');
    const response = service.request<{ status: string }>('query { status }');
    const request = httpTesting.expectOne('https://api.example.test/graphql');
    request.flush({ data: { status: 'ok' } });

    await expect(response).resolves.toEqual({ status: 'ok' });
  });

  it('fails GraphQL requests that do not respond within 15 seconds', async () => {
    vi.useFakeTimers();
    try {
      const response = service.request<{ status: string }>('query { status }');
      const request = httpTesting.expectOne('http://localhost:4000/graphql');
      const rejection = expect(response).rejects.toThrow('The API did not respond within 15 seconds.');

      await vi.advanceTimersByTimeAsync(15_000);
      await rejection;
      expect(request.cancelled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('deduplicates identical in-flight queries', async () => {
    const first = service.request<{ status: string }>('query { status }', { farmId: 'farm-1' });
    const second = service.request<{ status: string }>('query { status }', { farmId: 'farm-1' });
    const requests = httpTesting.match('http://localhost:4000/graphql');

    expect(requests).toHaveLength(1);
    requests[0].flush({ data: { status: 'ok' } });

    await expect(Promise.all([first, second])).resolves.toEqual([
      { status: 'ok' },
      { status: 'ok' },
    ]);
  });

  it('returns cached query data immediately and applies changed background data', async () => {
    const query = 'query { status }';
    const initialRequest = service.request<{ status: string }>(query);
    httpTesting.expectOne('http://localhost:4000/graphql').flush({ data: { status: 'cached' } });
    await expect(initialRequest).resolves.toEqual({ status: 'cached' });

    const onRefresh = vi.fn();
    const cachedResponse = service.request(query, {}, onRefresh);
    await expect(cachedResponse).resolves.toEqual({ status: 'cached' });

    httpTesting.expectOne('http://localhost:4000/graphql').flush({ data: { status: 'fresh' } });
    await vi.waitFor(() => expect(onRefresh).toHaveBeenCalledWith({ status: 'fresh' }));
  });

  it('invalidates cached queries after a successful mutation', async () => {
    const query = 'query { status }';
    const initialRequest = service.request<{ status: string }>(query);
    httpTesting.expectOne('http://localhost:4000/graphql').flush({ data: { status: 'old' } });
    await initialRequest;

    const mutation = service.request<{ updateStatus: boolean }>(
      'mutation { updateStatus }',
    );
    httpTesting.expectOne('http://localhost:4000/graphql').flush({ data: { updateStatus: true } });
    await mutation;

    const refreshedRequest = service.request<{ status: string }>(query);
    httpTesting.expectOne('http://localhost:4000/graphql').flush({ data: { status: 'new' } });
    await expect(refreshedRequest).resolves.toEqual({ status: 'new' });
  });

  it('leaves mutation success feedback to the calling screen', async () => {
    const notifications = TestBed.inject(NotificationService);
    const success = vi.spyOn(notifications, 'success');
    const response = service.request<{ setFertilizerActive: boolean }>(
      'mutation { setFertilizerActive }',
    );
    const request = httpTesting.expectOne('http://localhost:4000/graphql');
    request.flush({ data: { setFertilizerActive: true } });

    await expect(response).resolves.toEqual({ setFertilizerActive: true });
    expect(success).not.toHaveBeenCalled();
  });

  it('sends a saved Bearer token with GraphQL requests', async () => {
    sessionStorage.setItem('auth_token', 'signed-token');
    const response = service.request<{ status: string }>('query { status }');
    const request = httpTesting.expectOne('http://localhost:4000/graphql');
    expect(request.request.headers.get('Authorization')).toBe('Bearer signed-token');
    request.flush({ data: { status: 'ok' } });

    await expect(response).resolves.toEqual({ status: 'ok' });
  });

  it('does not show an unauthenticated toast after the session is cleared', async () => {
    const authState = TestBed.inject(AuthStateService);
    authState.setUser({
      id: 'user-1',
      name: 'Owner',
      mobile: null,
      email: null,
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    });
    authState.setAccessToken('signed-token');
    const notifications = TestBed.inject(NotificationService);
    const errorNotification = vi.spyOn(notifications, 'error');
    const response = service.request('query { protectedOperation }');
    const request = httpTesting.expectOne('http://localhost:4000/graphql');

    authState.clear();
    request.flush({
      errors: [{
        message: 'Sign in before using this operation.',
        extensions: { code: 'UNAUTHENTICATED' },
      }],
    });

    await expect(response).rejects.toThrow('Sign in before using this operation.');
    expect(errorNotification).not.toHaveBeenCalled();
  });

  it('returns an actionable error when the API cannot be reached', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = service.request('query { status }');
    const request = httpTesting.expectOne('http://localhost:4000/graphql');
    request.error(new ProgressEvent('error'));

    await expect(response).rejects.toThrow(
      'Cannot reach the API at http://localhost:4000/graphql. Check that the backend is running and CORS allows this app.',
    );
    expect(consoleError).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});
