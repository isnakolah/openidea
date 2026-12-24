namespace Acme.Orders.Web.Endpoints.V1;

internal static class V1Endpoints
{
    public static void MapV1Endpoints(this RouteGroupBuilder group, ApiVersionSet apiVersionSet, IWebHostEnvironment env)
    {
        group.MapV1OrderEndpoints(apiVersionSet);
        group.MapV1MenuReviewEndpoints(apiVersionSet);
        group.MapV1TableEndpoints(apiVersionSet);
        group.MapV1CacheEndpoints(apiVersionSet);

        // QA test-setup endpoints - mapped everywhere so they reach the generated client, but the
        // IsTestEndpointsEnabled feature flag decides whether they answer
        group.MapV1TestOrderEndpoints(apiVersionSet);

        // stubs for the integration test suite, not intended for deployed environments
        if (env.IsTest() || env.IsDevelopment())
        {
            group.MapV1TestEndpoints(apiVersionSet);
        }
    }
}
