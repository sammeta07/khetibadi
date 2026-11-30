import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { apiErrorInterceptor } from '../interceptors/api-error.interceptor';
import { authHeaderInterceptor } from '../interceptors/auth-header.interceptor';
import { graphqlEndpointInterceptor } from '../interceptors/graphql-endpoint.interceptor';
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
    sessionStorage.setItem('khetibadi-access-token', 'signed-token');
    const response = service.request<{ status: string }>('query { status }');
    const request = httpTesting.expectOne('http://localhost:4000/graphql');
    expect(request.request.headers.get('Authorization')).toBe('Bearer signed-token');
    request.flush({ data: { status: 'ok' } });

    await expect(response).resolves.toEqual({ status: 'ok' });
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
