namespace CoinRun;

/// <summary>What the coins are worth and what the player has.</summary>
public sealed class ScoreKeeper
{
    public const int PerCoin = 10;

    public int Score { get; private set; }

    public void Collect() => Score += PerCoin;

    public void Reset() => Score = 0;

    /// <summary>Goes on from a score that was kept while the game was rebuilt.</summary>
    public void GoOnFrom(int score) => Score = score;
}
