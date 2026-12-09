namespace Ra.CertificationManager.Api.Endpoints.V1;

internal static class V1Endpoints
{
    public static void MapV1Endpoints(this RouteGroupBuilder group, ApiVersionSet apiVersionSet, IWebHostEnvironment env)
    {
        group.MapV1ScopeEndpoints(apiVersionSet);
        group.MapV1IndicatorReviewEndpoints(apiVersionSet);

        // QA test-setup endpoints - mapped everywhere so they reach the generated clients, but the
        // IsTestEndpointsEnabled feature flag decides whether they answer
        group.MapV1TestScopeEndpoints(apiVersionSet);

        // stubs for the integration test suite, not intended for deployed environments
        if (env.IsTest() || env.IsNSwag())
        {
            group.MapV1TestEndpoints(apiVersionSet);
        }
    }
}
