Pod::Spec.new do |s|
  s.name = 'PulseSecureMetadata'
  s.version = '0.6.2'
  s.summary = 'Optional local debug metadata for Pulse RN'
  s.license = 'MIT'
  s.author = 'Pulse RN'
  s.homepage = 'https://localhost/pulse-rn'
  s.source = { :git => 'file://' + __dir__, :tag => s.version }
  s.platform = :ios, '15.1'
  s.source_files = 'ios/*.m'
  s.frameworks = 'Security', 'LocalAuthentication'
  s.dependency 'React-Core'
end
