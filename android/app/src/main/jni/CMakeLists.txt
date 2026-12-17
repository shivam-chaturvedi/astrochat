cmake_minimum_required(VERSION 3.13)

project(appmodules)

set(ASTRO_CPP_DIR ${PROJECT_ROOT_DIR}/../cpp)

include(${REACT_ANDROID_DIR}/cmake-utils/ReactNative-application.cmake)

# Swiss Ephemeris C sources (compiled strictly with -ffp-contract=off, no -ffast-math)
file(GLOB LIBSWE_SRCS CONFIGURE_DEPENDS ${ASTRO_CPP_DIR}/libswe/*.c)
add_library(libswe_static STATIC ${LIBSWE_SRCS})
target_include_directories(libswe_static PUBLIC ${ASTRO_CPP_DIR}/libswe)
target_compile_options(libswe_static PRIVATE -O2 -ffp-contract=off -Wno-unused-but-set-variable -Wno-sometimes-uninitialized)

# SQLite3 amalgamation with FTS5 enabled
add_library(sqlite3_astro STATIC ${ASTRO_CPP_DIR}/sqlite/sqlite3.c)
target_include_directories(sqlite3_astro PUBLIC ${ASTRO_CPP_DIR}/sqlite)
target_compile_definitions(sqlite3_astro PRIVATE SQLITE_ENABLE_FTS5=1 SQLITE_THREADSAFE=1)
target_compile_options(sqlite3_astro PRIVATE -O2 -ffp-contract=off)

# AstroChat shared C++ engine + TurboModule implementation
target_sources(${CMAKE_PROJECT_NAME} PRIVATE
  ${ASTRO_CPP_DIR}/NativePaths.cpp
  ${ASTRO_CPP_DIR}/TzResolver.cpp
  ${ASTRO_CPP_DIR}/AstroEngineCore.cpp
  ${ASTRO_CPP_DIR}/NativeAstroEngineModule.cpp
)

target_include_directories(${CMAKE_PROJECT_NAME} PUBLIC
  ${ASTRO_CPP_DIR}
  ${PROJECT_BUILD_DIR}/generated/source/codegen/jni/react/renderer/components/AstroChatSpec
)

target_compile_options(${CMAKE_PROJECT_NAME} PRIVATE -ffp-contract=off)
target_link_libraries(${CMAKE_PROJECT_NAME} libswe_static sqlite3_astro)
