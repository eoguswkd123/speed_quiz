package expo.modules.playgames

import com.google.android.gms.games.PlayGames
import com.google.android.gms.games.PlayGamesSdk
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Play 게임즈 서비스 v2 로그인 (기획안 3.3·9.2).
 * 1) 앱 실행 시 SDK가 자동 로그인 시도 → isAuthenticated()로 결과 확인
 * 2) 실패하면 signIn()으로 수동 로그인
 * 3) requestServerAuthCode()로 받은 코드를 게임 서버에 보내면, 서버가 Google에 확인해 플레이어 ID를 얻음
 *
 * 개발 빌드 도입 시 확인할 것: play-services-games-v2 최신 버전, Play Console APP_ID, 웹 클라이언트 ID
 */
class PlayGamesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PlayGames")

    OnCreate {
      appContext.reactContext?.let { PlayGamesSdk.initialize(it.applicationContext) }
    }

    AsyncFunction("isAuthenticated") { promise: Promise ->
      val activity = appContext.currentActivity
        ?: return@AsyncFunction promise.reject("E_NO_ACTIVITY", "화면이 없습니다", null)
      PlayGames.getGamesSignInClient(activity).isAuthenticated
        .addOnSuccessListener { promise.resolve(it.isAuthenticated) }
        .addOnFailureListener { promise.reject("E_AUTH_CHECK", it.message, it) }
    }

    AsyncFunction("signIn") { promise: Promise ->
      val activity = appContext.currentActivity
        ?: return@AsyncFunction promise.reject("E_NO_ACTIVITY", "화면이 없습니다", null)
      PlayGames.getGamesSignInClient(activity).signIn()
        .addOnSuccessListener { promise.resolve(it.isAuthenticated) }
        .addOnFailureListener { promise.reject("E_SIGN_IN", it.message, it) }
    }

    AsyncFunction("requestServerAuthCode") { serverClientId: String, promise: Promise ->
      val activity = appContext.currentActivity
        ?: return@AsyncFunction promise.reject("E_NO_ACTIVITY", "화면이 없습니다", null)
      PlayGames.getGamesSignInClient(activity)
        .requestServerSideAccess(serverClientId, /* forceRefreshToken = */ false)
        .addOnSuccessListener { promise.resolve(it) }
        .addOnFailureListener { promise.reject("E_SERVER_AUTH", it.message, it) }
    }
  }
}
