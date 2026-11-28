using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// The slice of save storage that backup/restore depends on. Two adapters exist —
/// <see cref="SaveService"/> on disk and an in-memory fake in tests — so the seam is real.
/// </summary>
public interface ISaveStore
{
	string GetSavesDirectory(GameInstance instance);

	string ImportSave(GameInstance instance, string sourceFolderPath);
}
