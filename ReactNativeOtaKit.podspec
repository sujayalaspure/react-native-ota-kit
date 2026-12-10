require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "ReactNativeOtaKit"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://github.com/sujayalaspure/react-native-ota-kit"
  s.license      = package["license"]
  s.authors      = "OTA Kit Contributors"

  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/sujayalaspure/react-native-ota-kit.git", :tag => "#{s.version}" }

  s.source_files = "ios/**/*.{h,m,mm,swift}"
  s.public_header_files = "ios/**/*.h"
  s.swift_version = "5.0"
  s.pod_target_xcconfig = {
    "DEFINES_MODULE" => "YES"
  }

  install_modules_dependencies(s)
end
