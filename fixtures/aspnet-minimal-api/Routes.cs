namespace Todos.Api;

/// <summary>Every route of the API, in one place.</summary>
public static class Routes
{
    public const string Api = "api/v1";

    public static class Todos
    {
        public const string Collection = "todos";
        public const string Item = Collection + "/{id:int}";
        public const string Complete = $"{Item}/complete";
    }
}
