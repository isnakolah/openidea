using Godot;

namespace CoinRun;

/// <summary>Lays out the coins and shows the score. R starts again.</summary>
public partial class Main : Node3D
{
    private const int CoinCount = 8;

    private readonly ScoreKeeper _keeper = new();
    private Label _label = null!;
    private int _collected;

    /// <summary>The score, for the HUD and for play tests.</summary>
    public int Score
    {
        get => _keeper.Score;
        set
        {
            _keeper.GoOnFrom(value);
            ShowScore();
        }
    }

    public override void _Ready()
    {
        _label = GetNode<Label>("Hud/Score");
        GetNode<Label>("Hud/PerCoin").Text = $"{ScoreKeeper.PerCoin} per coin";
        for (int i = 0; i < CoinCount; i++)
        {
            float angle = Mathf.Tau * i / CoinCount;
            AddCoin(new Vector3(Mathf.Cos(angle) * 5, 0.8f, Mathf.Sin(angle) * 5));
        }
        ShowScore();
        GD.Print("Coin Run started");
    }

    public override void _UnhandledKeyInput(InputEvent @event)
    {
        if (@event is not InputEventKey { Pressed: true, Echo: false, PhysicalKeycode: Key.R }) return;
        _keeper.Reset();
        GetTree().ReloadCurrentScene();
    }

    private void AddCoin(Vector3 position)
    {
        var coin = new Area3D { Position = position };
        coin.AddToGroup("coins");
        coin.AddChild(new CollisionShape3D { Shape = new SphereShape3D { Radius = 0.6f } });
        coin.AddChild(new MeshInstance3D
        {
            Mesh = new CylinderMesh { TopRadius = 0.45f, BottomRadius = 0.45f, Height = 0.12f },
            RotationDegrees = new Vector3(90, 0, 0),
            MaterialOverride = new StandardMaterial3D { AlbedoColor = Colors.Gold, Metallic = 0.6f, Roughness = 0.3f },
        });
        coin.BodyEntered += body =>
        {
            if (body is not Player) return;
            _collected++;
            _keeper.Collect();
            coin.QueueFree();
            ShowScore();
            GD.Print($"Coin collected: {_collected}/{CoinCount}, score {Score}");
        };
        AddChild(coin);
    }

    private void ShowScore() => _label.Text = $"Score {Score}";
}
