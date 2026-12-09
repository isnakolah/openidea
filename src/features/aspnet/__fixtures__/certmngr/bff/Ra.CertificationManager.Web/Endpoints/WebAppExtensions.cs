namespace Ra.CertificationManager.Web.Endpoints;

internal static class WebAppExtensions
{
    private const string VersionedApiPrefix = "api/v{version:apiVersion}";

    public static WebApplication MapCustomEndpoints(this WebApplication app, IWebHostEnvironment env)
    {
        app.MapAuthEndpoints();

        var versionSet = app.NewApiVersionSet()
            .HasApiVersion(new ApiVersion(1, 0))
            .ReportApiVersions()
            .Build();

        app.MapGroup(VersionedApiPrefix)
            .RequireAuthorization()
            .WithFeatureGate<IsAppEnabled>()
            .MapV1Endpoints(versionSet, env);

        // A second group over the same prefix, not a duplicate: ASP.NET *combines* group and endpoint
        // policies, so anything mapped above always carries the default policy's organizational
        // requirements. Support endpoints are reached before an organization is selected, so they need
        // a group whose only policy is Organizations.Read.All.
        app.MapGroup(VersionedApiPrefix)
            .RequireAuthorization(AuthPolicy.Organizations.ReadAll)
            .WithFeatureGate<IsAppEnabled>()
            .MapV1SupportEndpoints(versionSet);

        return app;
    }
}
