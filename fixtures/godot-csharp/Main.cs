using Godot;

namespace CoinRun;

/// <summary>Lays out the coins and keeps the score.</summary>
public partial class Main : Node3D
{
    private const int CoinCount = 8;

    private Label _score = null!;
    private int _collected;

    public override void _Ready()
    {
        _score = GetNode<Label>("Hud/Score");
        for (int i = 0; i < CoinCount; i++)
        {
            float angle = Mathf.Tau * i / CoinCount;
            AddCoin(new Vector3(Mathf.Cos(angle) * 5, 0.8f, Mathf.Sin(angle) * 5));
        }
        ShowScore();
        GD.Print("Coin Run started");
    }

    private void AddCoin(Vector3 position)
    {
        var coin = new Area3D { Position = position };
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
            coin.QueueFree();
            ShowScore();
            GD.Print($"Coin collected: {_collected}/{CoinCount}");
        };
        AddChild(coin);
    }

    private void ShowScore() =>
        _score.Text = _collected == CoinCount ? "You got them all!" : $"Coins {_collected} / {CoinCount}";
}
