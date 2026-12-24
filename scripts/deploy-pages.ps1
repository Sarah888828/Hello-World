param(
  [string]$ProjectName = "hello-world",
  [string]$Branch = "main"
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$coordinateFile = Join-Path $root "data\parking-coordinates.json"

# data/parking-coordinates.json is committed and deployed as a static asset from the project root.
# Only reviewed coordinates are listed; lots without an official coordinate are kept in "unverified".
if (Test-Path -LiteralPath $coordinateFile) {
  $payload = Get-Content -Raw -Encoding UTF8 $coordinateFile | ConvertFrom-Json
  if ($payload.count -ne $payload.coordinates.Count) {
    throw "Coordinate file count ($($payload.count)) does not match its records ($($payload.coordinates.Count))."
  }
  Write-Output "Coordinate asset: $($payload.coordinates.Count) reviewed records, $(@($payload.unverified).Count) unverified."
} else {
  Write-Warning "No data/parking-coordinates.json found. The site will clearly mark unverified destinations; no coordinates will be invented."
}

& wrangler pages deploy $root --project-name $ProjectName --branch $Branch
if ($LASTEXITCODE -ne 0) { throw "Wrangler deploy failed with exit code $LASTEXITCODE" }
