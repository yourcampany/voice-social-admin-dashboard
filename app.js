(() => {
  const $ = (id) => document.getElementById(id)
  const config = window.VOICE_SOCIAL_DASHBOARD_CONFIG || {}
  const state = { url: "", key: "", email: "", accessToken: "", refreshToken: "" }

  function setStatus(message, kind = "") {
    const element = $("statusMessage")
    element.textContent = message
    element.className = `status ${kind}`.trim()
  }

  function connection() {
    const url = $("supabaseUrl").value.trim().replace(/\/$/, "")
    const key = $("supabaseKey").value.trim()
    if (!/^https?:\/\//.test(url) || !key) throw new Error("Supabase URLと公開クライアントキーを入力してください。")
    state.url = url
    state.key = key
    return { url, key }
  }

  async function request(path, options = {}, useSession = true) {
    const { url, key } = connection()
    const headers = new Headers(options.headers || {})
    headers.set("apikey", key)
    headers.set("Content-Type", "application/json")
    if (useSession && state.accessToken) {
      headers.set("Authorization", `Bearer ${state.accessToken}`)
    } else {
      headers.delete("Authorization")
    }
    const response = await fetch(`${url}${path}`, { ...options, headers })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      if (response.status === 401 && state.refreshToken && useSession) {
        await refreshSession()
        return request(path, options, useSession)
      }
      const message = payload.msg || payload.message || payload.error_description || payload.error || `HTTP ${response.status}`
      throw new Error(message)
    }
    return payload
  }

  async function refreshSession() {
    const payload = await request("/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      body: JSON.stringify({ refresh_token: state.refreshToken }),
    }, false)
    state.accessToken = payload.access_token || ""
    state.refreshToken = payload.refresh_token || state.refreshToken
  }

  function showDashboard() {
    $("loginPanel").hidden = true
    $("dashboardPanel").hidden = false
    $("signOutButton").hidden = false
    $("emailInput").value = state.email
  }

  function showLogin() {
    $("loginPanel").hidden = false
    $("dashboardPanel").hidden = true
    $("signOutButton").hidden = true
    $("codeForm").hidden = true
    $("emailForm").hidden = false
  }

  async function loadSummary() {
    setStatus("集計を読み込んでいます…")
    try {
      const days = Number($("periodSelect").value)
      const rows = await request("/rest/v1/rpc/get_feature_usage_summary", {
        method: "POST",
        body: JSON.stringify({ p_days: days }),
      })
      const result = Array.isArray(rows) ? rows[0] : rows
      if (!result) throw new Error("集計結果がありません。")
      $("postCount").textContent = Number(result.post_count).toLocaleString("ja-JP")
      $("locationRate").textContent = `${Number(result.location_post_rate).toLocaleString("ja-JP", { maximumFractionDigits: 1 })}%`
      $("locationCount").textContent = `${Number(result.location_post_count).toLocaleString("ja-JP")} 件`
      $("mentionRate").textContent = `${Number(result.mention_post_rate).toLocaleString("ja-JP", { maximumFractionDigits: 1 })}%`
      $("mentionCount").textContent = `${Number(result.mention_post_count).toLocaleString("ja-JP")} 件`
      $("authorCount").textContent = Number(result.posting_author_count).toLocaleString("ja-JP")
      $("updatedAt").textContent = `更新: ${new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" }).format(new Date())}`
      setStatus("集計を更新しました。", "success")
    } catch (error) {
      if (/Analytics administrator access required|42501/i.test(error.message)) {
        setStatus("このアカウントは管理者として登録されていません。管理者設定を確認してください。", "error")
      } else {
        setStatus(`集計を取得できませんでした: ${error.message}`, "error")
      }
    }
  }

  $("environmentSelect").addEventListener("change", () => {
    const production = $("environmentSelect").value === "production"
    $("supabaseUrl").value = production ? "https://tiadwapduhfqgadwzobw.supabase.co" : "http://127.0.0.1:54321"
    $("supabaseKey").value = ""
    state.accessToken = ""
    state.refreshToken = ""
    showLogin()
    setStatus(production ? "Productionを選択しました。Productionへの接続は読み取り専用の集計取得に限ってください。" : "Local Supabaseを選択しました。")
  })

  $("emailForm").addEventListener("submit", async (event) => {
    event.preventDefault()
    try {
      connection()
      state.email = $("emailInput").value.trim()
      const allowLocalSignup = $("environmentSelect").value === "local"
      await request("/auth/v1/otp", {
        method: "POST",
        body: JSON.stringify({ email: state.email, create_user: allowLocalSignup }),
      }, false)
      $("emailForm").hidden = true
      $("codeForm").hidden = false
      setStatus("確認コードを送信しました。メールの受信箱と迷惑メールフォルダを確認してください。", "success")
    } catch (error) {
      setStatus(`確認コードを送信できませんでした: ${error.message}`, "error")
    }
  })

  $("codeForm").addEventListener("submit", async (event) => {
    event.preventDefault()
    try {
      const payload = await request("/auth/v1/verify", {
        method: "POST",
        body: JSON.stringify({ email: state.email, token: $("codeInput").value.trim(), type: "email" }),
      }, false)
      if (!payload.access_token) throw new Error("ログインセッションが取得できませんでした。")
      state.accessToken = payload.access_token
      state.refreshToken = payload.refresh_token || ""
      showDashboard()
      await loadSummary()
    } catch (error) {
      setStatus(`ログインできませんでした: ${error.message}`, "error")
    }
  })

  $("periodSelect").addEventListener("change", loadSummary)
  $("signOutButton").addEventListener("click", async () => {
    try {
      if (state.accessToken) await request("/auth/v1/logout", { method: "POST" })
    } catch {
      // Clear the in-memory credentials even if the server session already expired.
    }
    state.accessToken = ""
    state.refreshToken = ""
    showLogin()
    setStatus("ログアウトしました。")
  })
  if (config.productionOnly === true) {
    $("environmentSelect").value = "production"
    $("environmentSelect").disabled = true
    $("connectionPanel").hidden = true
    $("environmentField").hidden = true
    $("supabaseUrl").value = config.supabaseUrl || "https://tiadwapduhfqgadwzobw.supabase.co"
    $("supabaseKey").value = config.apiKey || ""
    $("supabaseKey").readOnly = true
    setStatus("Productionの集計画面です。管理者アカウントでログインしてください。")
  } else {
    $("environmentSelect").dispatchEvent(new Event("change"))
  }
})()
