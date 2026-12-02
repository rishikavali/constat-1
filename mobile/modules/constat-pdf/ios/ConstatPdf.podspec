Pod::Spec.new do |spec|
  spec.name = 'ConstatPdf'
  spec.version = '1.0.0'
  spec.summary = 'Private attachment preview for ConStat'
  spec.homepage = 'https://constat.app'
  spec.license = { :type => 'Proprietary' }
  spec.author = 'ConStat'
  spec.source = { :path => '.' }
  spec.platform = :ios, '16.4'
  spec.swift_version = '5.9'
  spec.static_framework = true
  spec.dependency 'ExpoModulesCore'
  spec.source_files = '*.swift'
end
