param(
    [int]$Port = 8787,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PublicDir = Join-Path $RootDir 'public'
$DataDir = Join-Path $RootDir 'data'
$DataFile = Join-Path $DataDir 'user-data.json'

if (-not (Test-Path $DataDir)) {
    New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}

# In-memory caches
$script:NewsCache = @{
    Timestamp = [DateTime]::MinValue
    Articles = @()
}
$script:ArticleBodyCache = @{}
$script:DictCache = @{}
$script:TransCache = @{}

$script:Feeds = @(
    # 完整长文杂志/报纸级源（The Conversation 原生包含完整 Atom 长文，每篇 500-1200+ 词）
    @{ Name = 'The Conversation'; Category = 'world'; Url = 'https://theconversation.com/global/articles.atom'; MaxItems = 14 },
    @{ Name = 'Aeon Magazine'; Category = 'education'; Url = 'https://aeon.co/feed.rss'; MaxItems = 6 },
    @{ Name = 'ScienceDaily'; Category = 'science'; Url = 'https://www.sciencedaily.com/rss/all.xml'; MaxItems = 8 },
    # 热门英文报纸/新闻源（配合 /api/article 自动抽取原网页完整正文）
    @{ Name = 'The Guardian'; Category = 'world'; Url = 'https://www.theguardian.com/world/rss'; MaxItems = 8 },
    @{ Name = 'BBC World'; Category = 'world'; Url = 'https://feeds.bbci.co.uk/news/world/rss.xml'; MaxItems = 6 },
    @{ Name = 'BBC Tech'; Category = 'tech'; Url = 'https://feeds.bbci.co.uk/news/technology/rss.xml'; MaxItems = 6 },
    @{ Name = 'BBC Science'; Category = 'science'; Url = 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml'; MaxItems = 6 },
    @{ Name = 'BBC Education'; Category = 'education'; Url = 'https://feeds.bbci.co.uk/news/education/rss.xml'; MaxItems = 5 },
    @{ Name = 'NPR News'; Category = 'world'; Url = 'https://feeds.npr.org/1001/rss.xml'; MaxItems = 5 },
    @{ Name = 'Global Times'; Category = 'china'; Url = 'https://www.globaltimes.cn/rss/outbrain.xml'; MaxItems = 5 },
    @{ Name = 'Xinhua English'; Category = 'china'; Url = 'http://www.news.cn/english/rss/worldrss.xml'; MaxItems = 5 }
)

$MimeTypes = @{
    '.html' = 'text/html; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.svg'  = 'image/svg+xml'
    '.png'  = 'image/png'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.ico'  = 'image/x-icon'
}

function Strip-Html([string]$html) {
    if ([string]::IsNullOrWhiteSpace($html)) { return '' }
    $text = $html -replace '(?is)<script[^>]*>.*?</script>', ' '
    $text = $text -replace '(?is)<style[^>]*>.*?</style>', ' '
    $text = $text -replace '(?i)<br\s*/?>', "`n"
    $text = $text -replace '(?i)</p>', "`n`n"
    $text = $text -replace '<[^>]+>', ' '
    $text = [System.Net.WebUtility]::HtmlDecode($text)
    $text = $text -replace '\r', ''
    $text = $text -replace '[ \t]+', ' '
    $text = $text -replace '\n{3,}', "`n`n"
    return $text.Trim()
}

function Get-WordCount([string]$text) {
    if ([string]::IsNullOrWhiteSpace($text)) { return 0 }
    return ([regex]::Matches($text, "[A-Za-z]+(?:'[A-Za-z]+)?")).Count
}

function Estimate-Level([string]$text) {
    $words = [regex]::Matches($text, "[A-Za-z]{2,}")
    if ($words.Count -eq 0) { return 'CET-4' }
    $totalLen = 0
    $longCount = 0
    foreach ($m in $words) {
        $len = $m.Value.Length
        $totalLen += $len
        if ($len -ge 8) { $longCount++ }
    }
    $avgLen = $totalLen / $words.Count
    $longRatio = $longCount / $words.Count
    if ($avgLen -lt 4.6 -and $longRatio -lt 0.10) { return 'A2' }
    if ($avgLen -lt 5.15 -and $longRatio -lt 0.17) { return 'CET-4' }
    if ($avgLen -lt 5.65 -and $longRatio -lt 0.24) { return 'CET-6' }
    return 'IELTS'
}

function Fetch-Text([string]$url, [int]$timeoutSec = 7) {
    $req = [System.Net.HttpWebRequest]::Create($url)
    $req.Timeout = $timeoutSec * 1000
    $req.ReadWriteTimeout = $timeoutSec * 1000
    $req.UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
    $req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
    $resp = $req.GetResponse()
    try {
        $stream = $resp.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
        return $reader.ReadToEnd()
    } finally {
        $resp.Close()
    }
}

function Clean-Paragraphs([string]$rawBody) {
    if ([string]::IsNullOrWhiteSpace($rawBody)) { return @() }
    $body = $rawBody -replace '(?i)\(Image credit:[^)]*\)', ''
    $body = $body -replace '(?i)Continue reading\.\.\.', ''
    $body = $body -replace '(?i)Read more:.*$', ''
    $body = $body -replace '(?i)Sign up (?:to|for) our .*?newsletter.*$', ''
    $body = $body -replace '(?i)This article is republished from .*$', ''
    $body = $body -replace '(?i)Photo by .*?$', ''
    $paras = @($body -split '\n\n+' | ForEach-Object { $_.Trim() } | Where-Object {
        $_.Length -ge 35 -and
        $_ -notmatch '^(?i)(advertisement|subscribe|follow us|copyright|all rights reserved|click here|read more|share this|cookie)'
    })
    return $paras
}

function Fetch-FullArticle([string]$url) {
    if ([string]::IsNullOrWhiteSpace($url)) { return @() }
    if ($script:ArticleBodyCache.ContainsKey($url)) {
        return $script:ArticleBodyCache[$url]
    }
    try {
        $html = Fetch-Text -url $url -timeoutSec 8
        if ([string]::IsNullOrWhiteSpace($html)) { return @() }

        # 优先取 <article> 或 <main> 区域内的段落
        $scope = $html
        if ($html -match '(?is)<article[^>]*>(.*?)</article>') {
            $scope = $matches[1]
        } elseif ($html -match '(?is)<main[^>]*>(.*?)</main>') {
            $scope = $matches[1]
        }

        $scope = $scope -replace '(?is)<(script|style|nav|header|footer|aside|figure|noscript|form)[^>]*>.*?</\1>', ' '
        $pMatches = [regex]::Matches($scope, '(?is)<p[^>]*>(.*?)</p>')
        $paras = New-Object System.Collections.Generic.List[string]
        $seen = New-Object 'System.Collections.Generic.HashSet[string]'
        foreach ($m in $pMatches) {
            $txt = Strip-Html $m.Groups[1].Value
            if ($txt.Length -lt 45) { continue }
            if ($txt -match '^(?i)(advertisement|subscribe|sign up|follow us|copyright|all rights reserved|cookie|privacy policy|terms of use|read more|share this|image source|photo credit|\(image credit|get the best of|we use cookies)') { continue }
            if ($txt -match '©|All rights reserved') { continue }
            $key = $txt.Substring(0, [Math]::Min(50, $txt.Length)).ToLower()
            if ($seen.Contains($key)) { continue }
            [void]$seen.Add($key)
            $paras.Add($txt)
            if ($paras.Count -ge 28) { break }
        }
        $arr = $paras.ToArray()
        if ($arr.Count -ge 3) {
            $script:ArticleBodyCache[$url] = $arr
        }
        return $arr
    } catch {
        Write-Host "[Article] Skip $url : $($_.Exception.Message)" -ForegroundColor DarkYellow
        return @()
    }
}

function Infer-Category([string]$text, [string]$defaultCat) {
    $t = $text.ToLower()
    if ($t -match '\b(ai|artificial intelligence|robot|chip|software|cyber|digital|tech|smartphone|algorithm|quantum)\b') { return 'tech' }
    if ($t -match '\b(climate|carbon|planet|species|ocean|forest|energy|solar|science|brain|sleep|health|virus|space|nasa|dna|biology|research)\b') { return 'science' }
    if ($t -match '\b(china|beijing|shanghai|chinese)\b') { return 'china' }
    if ($t -match '\b(school|student|university|education|book|history|art|culture|museum|music|film|psychology|philosophy)\b') { return 'education' }
    return $defaultCat
}

function Get-NewsArticles([bool]$forceRefresh = $false) {
    $age = ([DateTime]::UtcNow - $script:NewsCache.Timestamp).TotalMinutes
    if (-not $forceRefresh -and $script:NewsCache.Articles.Count -gt 0 -and $age -lt 15) {
        return $script:NewsCache.Articles
    }

    $articles = New-Object System.Collections.Generic.List[object]
    $seenTitles = New-Object 'System.Collections.Generic.HashSet[string]'

    foreach ($feed in $script:Feeds) {
        try {
            $xmlText = Fetch-Text -url $feed.Url -timeoutSec 9
            if ([string]::IsNullOrWhiteSpace($xmlText)) { continue }
            [xml]$doc = $xmlText
            $maxItems = if ($feed.MaxItems) { [int]$feed.MaxItems } else { 8 }

            # 支持 RSS <item> 和 Atom <entry>
            $nodes = $doc.SelectNodes('//*[local-name()="item" or local-name()="entry"]')
            if ($null -eq $nodes) { continue }

            $count = 0
            foreach ($item in $nodes) {
                if ($count -ge $maxItems) { break }

                $titleNode = $item.SelectSingleNode('*[local-name()="title"]')
                $rawTitle = if ($titleNode) { $titleNode.InnerText } else { '' }
                $title = Strip-Html $rawTitle
                if ([string]::IsNullOrWhiteSpace($title) -or $title.Length -lt 15) { continue }

                $normTitle = ($title.ToLower() -replace '[^a-z0-9]', '')
                if ($seenTitles.Contains($normTitle)) { continue }
                [void]$seenTitles.Add($normTitle)

                $link = ''
                $linkNodes = $item.SelectNodes('*[local-name()="link"]')
                if ($linkNodes) {
                    foreach ($ln in $linkNodes) {
                        $href = $ln.GetAttribute('href')
                        $rel = $ln.GetAttribute('rel')
                        if ($href -and ($rel -eq 'alternate' -or [string]::IsNullOrEmpty($rel))) {
                            $link = $href.Trim(); break
                        }
                        if ($ln.InnerText -and $ln.InnerText.Trim().StartsWith('http')) {
                            $link = $ln.InnerText.Trim(); break
                        }
                    }
                }

                $descNode = $item.SelectSingleNode('*[local-name()="description" or local-name()="summary"]')
                $rawDesc = if ($descNode) { $descNode.InnerText } else { '' }

                $contentNode = $item.SelectSingleNode('*[local-name()="encoded" or local-name()="content"]')
                $rawContent = if ($contentNode) { $contentNode.InnerText } else { '' }

                $bestRaw = if ($rawContent.Length -gt $rawDesc.Length) { $rawContent } else { $rawDesc }
                $bestBody = Strip-Html $bestRaw
                $paras = Clean-Paragraphs $bestBody
                if ($paras.Count -eq 0 -and $bestBody.Length -ge 45) { $paras = @($bestBody) }
                if ($paras.Count -eq 0) { continue }

                $dateNode = $item.SelectSingleNode('*[local-name()="pubDate" or local-name()="published" or local-name()="updated"]')
                $pubDate = if ($dateNode) { $dateNode.InnerText.Trim() } else { '' }

                $wc = Get-WordCount ($title + ' ' + ($paras -join ' '))
                $level = Estimate-Level ($paras -join ' ')
                $lengthBucket = if ($wc -lt 180) { 'short' } elseif ($wc -lt 450) { 'medium' } else { 'long' }
                $cat = Infer-Category ($title + ' ' + $paras[0]) $feed.Category

                $hash = [Math]::Abs($normTitle.GetHashCode())
                $articles.Add(@{
                    id          = "rss_$hash"
                    title       = $title
                    source      = $feed.Name
                    category    = $cat
                    url         = $link
                    publishedAt = $pubDate
                    paragraphs  = $paras
                    wordCount   = $wc
                    level       = $level
                    length      = $lengthBucket
                    isFullText  = ($wc -ge 220)
                    isLive      = $true
                })
                $count++
            }
        } catch {
            Write-Host "[RSS] Skip $($feed.Name): $($_.Exception.Message)" -ForegroundColor DarkYellow
        }
    }

    if ($articles.Count -gt 0) {
        # 优先把完整长文排在前面，让用户一打开就看到像报纸一样的文章
        $sorted = $articles | Sort-Object -Property @{Expression = { $_.wordCount }; Descending = $true}
        $script:NewsCache.Timestamp = [DateTime]::UtcNow
        $script:NewsCache.Articles = @($sorted)
    }
    return $script:NewsCache.Articles
}

function Lookup-Word([string]$word) {
    $clean = ($word.ToLower() -replace "[^a-z'-]", '').Trim("'-")
    if ([string]::IsNullOrWhiteSpace($clean)) {
        return @{ word = $word; explains = @(); ukPhone = ''; usPhone = ''; examTags = @(); sentences = @() }
    }
    if ($script:DictCache.ContainsKey($clean)) {
        return $script:DictCache[$clean]
    }

    $result = @{
        word      = $clean
        ukPhone   = ''
        usPhone   = ''
        explains  = @()
        examTags  = @()
        sentences = @()
        source    = 'youdao'
    }

    try {
        $encoded = [System.Uri]::EscapeDataString($clean)
        $jsonText = Fetch-Text -url "https://dict.youdao.com/jsonapi?q=$encoded" -timeoutSec 5
        $data = $jsonText | ConvertFrom-Json

        if ($data.ec -and $data.ec.word -and $data.ec.word.Count -gt 0) {
            $w = $data.ec.word[0]
            if ($w.ukphone) { $result.ukPhone = [string]$w.ukphone }
            if ($w.usphone) { $result.usPhone = [string]$w.usphone }
            if ($w.trs) {
                $expList = New-Object System.Collections.Generic.List[string]
                foreach ($tr in $w.trs) {
                    if ($tr.tr -and $tr.tr[0].l -and $tr.tr[0].l.i) {
                        $line = ($tr.tr[0].l.i -join '')
                        if ($line) { $expList.Add($line) }
                    }
                }
                $result.explains = $expList.ToArray()
            }
        }

        if ($data.ec -and $data.ec.exam_type) {
            $result.examTags = @($data.ec.exam_type)
        }

        if ($data.blng_sents_part -and $data.blng_sents_part.'sentence-pair') {
            $sents = New-Object System.Collections.Generic.List[object]
            foreach ($s in ($data.blng_sents_part.'sentence-pair' | Select-Object -First 2)) {
                $en = if ($s.sentence) { [string]$s.sentence } else { '' }
                $zh = if ($s.'sentence-translation') { [string]$s.'sentence-translation' } else { '' }
                if ($en) { $sents.Add(@{ en = $en; zh = $zh }) }
            }
            $result.sentences = $sents.ToArray()
        }
    } catch {
        # Fallback to suggest API
        try {
            $encoded = [System.Uri]::EscapeDataString($clean)
            $sugText = Fetch-Text -url "https://dict.youdao.com/suggest?num=1&ver=3.0&doctype=json&cache=false&le=en&q=$encoded" -timeoutSec 4
            $sug = $sugText | ConvertFrom-Json
            if ($sug.data -and $sug.data.entries -and $sug.data.entries.Count -gt 0) {
                $result.explains = @([string]$sug.data.entries[0].explain)
                $result.source = 'youdao-suggest'
            }
        } catch {}
    }

    # If still empty, try Free Dictionary API for English definition
    if ($result.explains.Count -eq 0) {
        try {
            $encoded = [System.Uri]::EscapeDataString($clean)
            $fdText = Fetch-Text -url "https://api.dictionaryapi.dev/api/v2/entries/en/$encoded" -timeoutSec 4
            $fd = $fdText | ConvertFrom-Json
            if ($fd -and $fd.Count -gt 0) {
                $entry = $fd[0]
                if (-not $result.ukPhone -and $entry.phonetic) { $result.ukPhone = ([string]$entry.phonetic).Trim('/') }
                $defs = New-Object System.Collections.Generic.List[string]
                foreach ($m in ($entry.meanings | Select-Object -First 2)) {
                    $pos = $m.partOfSpeech
                    $def = $m.definitions[0].definition
                    if ($def) { $defs.Add("[$pos] $def") }
                }
                $result.explains = $defs.ToArray()
                $result.source = 'freedict'
            }
        } catch {}
    }

    if ($result.explains.Count -gt 0) {
        $script:DictCache[$clean] = $result
    }
    return $result
}

function Translate-Text([string]$text, [object]$aiConfig = $null) {
    $trimmed = $text.Trim()
    if ([string]::IsNullOrWhiteSpace($trimmed)) {
        return @{ text = ''; translation = ''; mode = 'empty'; wordNotes = @() }
    }

    # Check cache only when no custom AI key is forced
    $cacheKey = $trimmed.ToLower()
    if ((-not $aiConfig -or -not $aiConfig.apiKey) -and $script:TransCache.ContainsKey($cacheKey)) {
        return $script:TransCache[$cacheKey]
    }

    # 1. Optional user-configured AI API (OpenAI compatible)
    if ($aiConfig -and $aiConfig.apiKey) {
        try {
            $baseUrl = if ($aiConfig.baseUrl) { ([string]$aiConfig.baseUrl).TrimEnd('/') } else { 'https://api.openai.com/v1' }
            $model = if ($aiConfig.model) { [string]$aiConfig.model } else { 'gpt-4o-mini' }
            $payload = @{
                model = $model
                messages = @(
                    @{ role = 'system'; content = '你是一位专业的英汉翻译与英语阅读助教。请将用户给出的英文翻译成自然流畅的中文，只输出中文译文。' },
                    @{ role = 'user'; content = $trimmed }
                )
                temperature = 0.2
            } | ConvertTo-Json -Depth 5
            $headers = @{ Authorization = "Bearer $($aiConfig.apiKey)" }
            $resp = Invoke-RestMethod -Uri "$baseUrl/chat/completions" -Method Post -Body ([System.Text.Encoding]::UTF8.GetBytes($payload)) -ContentType 'application/json; charset=utf-8' -Headers $headers -TimeoutSec 15
            $aiTrans = [string]$resp.choices[0].message.content
            if ($aiTrans) {
                return @{ text = $trimmed; translation = $aiTrans.Trim(); mode = 'ai'; wordNotes = @() }
            }
        } catch {
            Write-Host "[AI Translate] Fallback: $($_.Exception.Message)" -ForegroundColor DarkYellow
        }
    }

    # 2. Primary free full-paragraph translator: Youdao jsonapi_s (no API key, fast & reliable)
    try {
        $chunks = New-Object System.Collections.Generic.List[string]
        if ($trimmed.Length -le 450) {
            $chunks.Add($trimmed)
        } else {
            # 按句子切分长段落，防止单次 URL 过长
            $sents = $trimmed -split '(?<=[.!?])\s+'
            $cur = ''
            foreach ($s in $sents) {
                if ($cur.Length -gt 0 -and ($cur.Length + $s.Length + 1) -gt 420) {
                    $chunks.Add($cur)
                    $cur = $s
                } else {
                    $cur = if ($cur.Length -gt 0) { "$cur $s" } else { $s }
                }
            }
            if ($cur.Length -gt 0) { $chunks.Add($cur) }
        }

        $translatedParts = New-Object System.Collections.Generic.List[string]
        foreach ($chunk in $chunks) {
            $cEnc = [System.Uri]::EscapeDataString($chunk)
            $yText = Fetch-Text -url "https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&q=$cEnc&le=en" -timeoutSec 7
            $yJson = $yText | ConvertFrom-Json
            if ($yJson -and $yJson.fanyi -and $yJson.fanyi.tran) {
                $translatedParts.Add(([string]$yJson.fanyi.tran).Trim())
            }
        }
        if ($translatedParts.Count -gt 0) {
            $yt = ($translatedParts -join '').Trim()
            if ($yt) {
                $res = @{ text = $trimmed; translation = $yt; mode = 'youdao'; wordNotes = @() }
                $script:TransCache[$cacheKey] = $res
                return $res
            }
        }
    } catch {
        Write-Host "[Youdao Translate] Fallback: $($_.Exception.Message)" -ForegroundColor DarkYellow
    }

    $encoded = [System.Uri]::EscapeDataString($trimmed)

    # 3. Try Google Translate free endpoint (if not rate-limited)
    try {
        $gText = Fetch-Text -url "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=$encoded" -timeoutSec 4
        $gJson = $gText | ConvertFrom-Json
        if ($gJson -and $gJson[0]) {
            $sb = New-Object System.Text.StringBuilder
            foreach ($seg in $gJson[0]) {
                if ($seg[0]) { [void]$sb.Append([string]$seg[0]) }
            }
            $gt = $sb.ToString().Trim()
            if ($gt) {
                $res = @{ text = $trimmed; translation = $gt; mode = 'google'; wordNotes = @() }
                $script:TransCache[$cacheKey] = $res
                return $res
            }
        }
    } catch {}

    # 3. Try MyMemory free API
    try {
        $mmText = Fetch-Text -url "https://api.mymemory.translated.net/get?q=$encoded&langpair=en|zh-CN&de=readflow@example.com" -timeoutSec 4
        $mmJson = $mmText | ConvertFrom-Json
        if ($mmJson -and $mmJson.responseData -and $mmJson.responseData.translatedText) {
            $mt = [string]$mmJson.responseData.translatedText
            if ($mt -and $mt -notmatch 'MYMEMORY WARNING') {
                $res = @{ text = $trimmed; translation = $mt; mode = 'mymemory'; wordNotes = @() }
                $script:TransCache[$cacheKey] = $res
                return $res
            }
        }
    } catch {}

    return @{
        text = $trimmed
        translation = ''
        mode = 'unavailable'
        wordNotes = @()
    }
}

function Send-Json($response, $obj, [int]$statusCode = 200) {
    $response.StatusCode = $statusCode
    $response.ContentType = 'application/json; charset=utf-8'
    $response.Headers.Add('Access-Control-Allow-Origin', '*')
    $response.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    $response.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')
    $json = $obj | ConvertTo-Json -Depth 8 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $response.ContentLength64 = $bytes.Length
    $response.OutputStream.Write($bytes, 0, $bytes.Length)
    $response.OutputStream.Close()
}

function Read-Body($request) {
    $reader = New-Object System.IO.StreamReader($request.InputStream, [System.Text.Encoding]::UTF8)
    try {
        return $reader.ReadToEnd()
    } finally {
        $reader.Close()
    }
}

function Get-QueryParam($request, [string]$name) {
    $val = $request.QueryString[$name]
    if ($null -eq $val) { return '' }
    return [string]$val
}

# Start HTTP Listener
$listener = New-Object System.Net.HttpListener
$prefix = "http://127.0.0.1:$Port/"
$listener.Prefixes.Add($prefix)
$listener.Start()

Write-Host "ReadFlow server running at $prefix" -ForegroundColor Green

if (-not $NoBrowser) {
    try { Start-Process $prefix } catch {}
}

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response
        $path = $request.Url.AbsolutePath

        try {
            if ($request.HttpMethod -eq 'OPTIONS') {
                Send-Json $response @{ ok = $true }
                continue
            }

            if ($path -eq '/api/health') {
                Send-Json $response @{ ok = $true; time = [DateTime]::UtcNow.ToString('o') }
                continue
            }

            if ($path -eq '/api/news') {
                $refresh = (Get-QueryParam $request 'refresh') -eq '1'
                $articles = Get-NewsArticles -forceRefresh $refresh
                Send-Json $response @{
                    ok = $true
                    count = $articles.Count
                    cachedAt = $script:NewsCache.Timestamp.ToString('o')
                    articles = $articles
                }
                continue
            }

            if ($path -eq '/api/article') {
                $url = Get-QueryParam $request 'url'
                $paras = Fetch-FullArticle -url $url
                $wc = if ($paras.Count -gt 0) { Get-WordCount ($paras -join ' ') } else { 0 }
                $level = if ($paras.Count -gt 0) { Estimate-Level ($paras -join ' ') } else { '' }
                Send-Json $response @{
                    ok = ($paras.Count -ge 3)
                    paragraphs = $paras
                    wordCount = $wc
                    level = $level
                }
                continue
            }

            if ($path -eq '/api/dict') {
                $word = Get-QueryParam $request 'word'
                $info = Lookup-Word $word
                Send-Json $response @{ ok = $true; data = $info }
                continue
            }

            if ($path -eq '/api/translate') {
                if ($request.HttpMethod -eq 'POST') {
                    $raw = Read-Body $request
                    $body = $raw | ConvertFrom-Json
                    $res = Translate-Text -text ([string]$body.text) -aiConfig $body.aiConfig
                    Send-Json $response @{ ok = $true; data = $res }
                } else {
                    $text = Get-QueryParam $request 'text'
                    $res = Translate-Text -text $text
                    Send-Json $response @{ ok = $true; data = $res }
                }
                continue
            }

            if ($path -eq '/api/data') {
                if ($request.HttpMethod -eq 'POST') {
                    $raw = Read-Body $request
                    [System.IO.File]::WriteAllText($DataFile, $raw, [System.Text.Encoding]::UTF8)
                    Send-Json $response @{ ok = $true }
                } else {
                    if (Test-Path $DataFile) {
                        $saved = [System.IO.File]::ReadAllText($DataFile, [System.Text.Encoding]::UTF8)
                        $response.StatusCode = 200
                        $response.ContentType = 'application/json; charset=utf-8'
                        $bytes = [System.Text.Encoding]::UTF8.GetBytes($saved)
                        $response.ContentLength64 = $bytes.Length
                        $response.OutputStream.Write($bytes, 0, $bytes.Length)
                        $response.OutputStream.Close()
                    } else {
                        Send-Json $response @{ vocab = @(); history = @(); settings = $null }
                    }
                }
                continue
            }

            if ($path -eq '/api/ai/generate' -and $request.HttpMethod -eq 'POST') {
                $raw = Read-Body $request
                $body = $raw | ConvertFrom-Json
                if (-not $body.aiConfig -or -not $body.aiConfig.apiKey) {
                    Send-Json $response @{ ok = $false; fallback = $true; message = '未配置 API Key，已使用本地智能引擎生成文章。' }
                    continue
                }
                $ai = $body.aiConfig
                $baseUrl = if ($ai.baseUrl) { ([string]$ai.baseUrl).TrimEnd('/') } else { 'https://api.openai.com/v1' }
                $model = if ($ai.model) { [string]$ai.model } else { 'gpt-4o-mini' }
                $wordsList = ($body.words -join ', ')
                $level = if ($body.level) { [string]$body.level } else { 'CET-4' }
                $lengthLabel = switch ([string]$body.length) {
                    'short' { '150-220 words' }
                    'long'  { '380-480 words' }
                    default { '250-330 words' }
                }
                $topic = if ($body.topic) { [string]$body.topic } else { 'current life, technology, and culture' }

                $prompt = "Write an engaging, natural English reading article ($lengthLabel) tailored for a $level learner about $topic. Naturally include ALL of these target vocabulary words in context: $wordsList. Return strict JSON with keys: title (string), paragraphs (array of strings)."
                $payload = @{
                    model = $model
                    messages = @(
                        @{ role = 'system'; content = 'You are an expert English reading editor. Output valid JSON only, no markdown fences.' },
                        @{ role = 'user'; content = $prompt }
                    )
                    temperature = 0.7
                } | ConvertTo-Json -Depth 5
                $headers = @{ Authorization = "Bearer $($ai.apiKey)" }
                $resp = Invoke-RestMethod -Uri "$baseUrl/chat/completions" -Method Post -Body ([System.Text.Encoding]::UTF8.GetBytes($payload)) -ContentType 'application/json; charset=utf-8' -Headers $headers -TimeoutSec 25
                $content = [string]$resp.choices[0].message.content
                $content = $content -replace '(?s)^```json\s*', '' -replace '(?s)\s*```$', ''
                $articleObj = $content | ConvertFrom-Json
                Send-Json $response @{ ok = $true; article = $articleObj }
                continue
            }

            # Static files
            $relPath = if ($path -eq '/') { 'index.html' } else { $path.TrimStart('/').Replace('/', '\') }
            $fullPath = [System.IO.Path]::GetFullPath((Join-Path $PublicDir $relPath))
            if (-not $fullPath.StartsWith($PublicDir) -or -not (Test-Path $fullPath -PathType Leaf)) {
                $fullPath = Join-Path $PublicDir 'index.html'
            }
            $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()
            $mime = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' }
            $bytes = [System.IO.File]::ReadAllBytes($fullPath)
            $response.StatusCode = 200
            $response.ContentType = $mime
            $response.ContentLength64 = $bytes.Length
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
            $response.OutputStream.Close()
        } catch {
            Write-Host "[ERROR] $path : $($_.Exception.Message)" -ForegroundColor Red
            try {
                Send-Json $response @{ ok = $false; error = $_.Exception.Message } 500
            } catch {}
        }
    }
} finally {
    $listener.Stop()
    $listener.Close()
}
