using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// Shared record/storage primitives for the two recovery stores (file-level and save-level).
///
/// Both stores previously carried byte-for-byte copies of <c>SafeSegment</c> and the
/// temp-write + atomic-move record writer. That is a shallow duplication: deleting either
/// copy just moves the rule to the other caller. Concentrating them here gives one place
/// to fix a record-corruption bug, while the two stores keep their distinct record types,
/// layouts and consumption semantics behind their own interfaces.
/// </summary>
internal static class RecoveryStoreSupport
{
	internal static readonly JsonSerializerOptions RecordJsonOptions = new JsonSerializerOptions
	{
		PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
		WriteIndented = true
	};

	/// <summary>Keep an identifier to letters/digits/dash/underscore so it is a safe path segment.</summary>
	internal static string SafeSegment(string value)
	{
		if (string.IsNullOrWhiteSpace(value))
		{
			throw new InvalidOperationException("标识不能为空");
		}

		string cleaned = new string(value.Where(c => char.IsLetterOrDigit(c) || c == '-' || c == '_').ToArray());
		if (string.IsNullOrEmpty(cleaned) || cleaned == "." || cleaned == "..")
		{
			throw new InvalidOperationException("标识含非法字符：" + value);
		}

		return cleaned;
	}

	/// <summary>Write record.json via a temp file + atomic move so a crash never leaves a partial record.</summary>
	internal static async Task WriteRecordAsync<T>(string operationDir, T record)
	{
		Directory.CreateDirectory(operationDir);
		string recordPath = Path.Combine(operationDir, "record.json");
		string tempPath = recordPath + ".tmp";
		await File.WriteAllTextAsync(tempPath, JsonSerializer.Serialize(record, RecordJsonOptions)).ConfigureAwait(false);
		File.Move(tempPath, recordPath, overwrite: true);
	}
}
