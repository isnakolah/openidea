namespace Ra.CertificationManager.Api.Endpoints;

internal static class WebAppExtensions
{
    public static void MapCustomEndpoints(this WebApplication app, IWebHostEnvironment env)
    {
        var versionSet = app.NewApiVersionSet()
            .HasApiVersion(new ApiVersion(1, 0))
            .ReportApiVersions()
            .Build();

        app.MapGroup("api/v{version:apiVersion}")
            .WithFeatureGate<IsApiEnabled>()
            .RequireAuthorization(AuthPolicy.AuthenticatedUser)
            .MapV1Endpoints(versionSet, env);
    }
}
