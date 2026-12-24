import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: session.role)
        // Do not open a second guide for noninteractive displays or AirPlay.
        if session.role == .windowApplication { config.delegateClass = SceneDelegate.self }
        return config
    }
}
