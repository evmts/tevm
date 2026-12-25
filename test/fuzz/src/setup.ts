import fc from 'fast-check'

// fast-check caps generated sizes at about 10 by default, even when an arbitrary declares a larger
// maximum. This must run before any spec builds its arbitraries, because they read it on creation.
fc.configureGlobal({ ...fc.readConfigureGlobal(), defaultSizeToMaxWhenMaxSpecified: true })
