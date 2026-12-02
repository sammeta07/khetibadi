import { API_URL_STORAGE_KEY, migrateLegacyGraphqlEndpoint } from './graphql-endpoint.interceptor';

describe('migrateLegacyGraphqlEndpoint', () => {
  beforeEach(() => localStorage.removeItem(API_URL_STORAGE_KEY));

  it('replaces a saved Render endpoint with the production Vercel endpoint', () => {
    const savedEndpoint = ['https://khetibadi-backend.onrender', 'com/graphql'].join('.');
    localStorage.setItem(API_URL_STORAGE_KEY, savedEndpoint);

    migrateLegacyGraphqlEndpoint();

    expect(localStorage.getItem(API_URL_STORAGE_KEY))
      .toBe('https://khetibadi-backend.vercel.app/graphql');
  });

  it('preserves custom endpoints that do not use Render', () => {
    localStorage.setItem(API_URL_STORAGE_KEY, 'https://api.example.test/graphql');

    migrateLegacyGraphqlEndpoint();

    expect(localStorage.getItem(API_URL_STORAGE_KEY))
      .toBe('https://api.example.test/graphql');
  });
});
