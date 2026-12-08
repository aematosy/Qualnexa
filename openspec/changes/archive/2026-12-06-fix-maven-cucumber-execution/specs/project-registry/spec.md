# Spec Delta

## ADDED Requirements

### Requirement: Archivos del catálogo de tests

Al inspeccionar un proyecto, el sistema SHALL ignorar archivos y directorios ocultos (cuyo nombre empieza por `.`), incluidos los archivos de metadatos que crea macOS (`._*`, `.DS_Store`), de modo que no aparezcan como features, specs ni tests.

#### Scenario: Disco con metadatos de macOS

- **WHEN** el proyecto está en un volumen donde macOS crea `._loginOpenCart.feature` junto a `loginOpenCart.feature`
- **THEN** el catálogo contiene solo `loginOpenCart.feature`
