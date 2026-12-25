cmake_minimum_required(VERSION 3.16)
project(fatloader_u VERSION 0.11.7 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT DEFINED ENV{DEVKITPRO})
  message(FATAL_ERROR "DEVKITPRO non defini. Utilisez ./build.sh ou l'image Docker devkitpro/devkitppc.")
endif()

if(DEFINED ENV{WUT_ROOT} AND NOT "$ENV{WUT_ROOT}" STREQUAL "")
  set(WUT_ROOT "$ENV{WUT_ROOT}")
else()
  set(WUT_ROOT "$ENV{DEVKITPRO}/wut")
endif()
set(PORTLIBS_WIIU "$ENV{DEVKITPRO}/portlibs/wiiu")

find_path(MOCHA_INCLUDE_DIR mocha/mocha.h
  HINTS
    "${WUT_ROOT}/usr/include"
    "${WUT_ROOT}/include"
    "${PORTLIBS_WIIU}/include"
  NO_CMAKE_FIND_ROOT_PATH
)

find_library(MOCHA_LIBRARY mocha
  HINTS
    "${WUT_ROOT}/usr/lib"
    "${WUT_ROOT}/lib"
    "${PORTLIBS_WIIU}/lib"
  NO_CMAKE_FIND_ROOT_PATH
)

if(NOT MOCHA_INCLUDE_DIR OR NOT MOCHA_LIBRARY)
  message(FATAL_ERROR "libmocha introuvable (mocha/mocha.h ou libmocha.a). Verifiez WUT_ROOT=${WUT_ROOT}.")
endif()

message(STATUS "libmocha headers : ${MOCHA_INCLUDE_DIR}")
message(STATUS "libmocha library : ${MOCHA_LIBRARY}")

add_executable(fatloader_u
  src/main.cpp
  src/fs/fat32_scanner.cpp
  src/fs/fat32_splitter.cpp
  src/launcher/title_launcher.cpp
  src/ui/gamepad_ui.cpp
)

target_compile_definitions(fatloader_u PRIVATE
  __WIIU__
  __WUT__
  _FILE_OFFSET_BITS=64
)

target_compile_options(fatloader_u PRIVATE
  -Wall
  -Wextra
  -Wshadow
)

target_include_directories(fatloader_u PRIVATE
  src
  "${MOCHA_INCLUDE_DIR}"
  "${WUT_ROOT}/usr/include"
  "${WUT_ROOT}/include"
  "${PORTLIBS_WIIU}/include"
)

target_link_directories(fatloader_u PRIVATE
  "${WUT_ROOT}/usr/lib"
  "${WUT_ROOT}/lib"
  "${PORTLIBS_WIIU}/lib"
)

# Ordre crucial pour GNU ld : libmocha depend de libwut
target_link_libraries(fatloader_u PRIVATE
  "${MOCHA_LIBRARY}"
  wut
  m
)

wut_create_rpx(fatloader_u)

if(EXISTS "${CMAKE_SOURCE_DIR}/assets/icon.png")
  wut_create_wuhb(fatloader_u
    NAME "FATLoader U"
    SHORTNAME "FATLoader U"
    AUTHOR "FATLoader U"
    ICON ${CMAKE_SOURCE_DIR}/assets/icon.png
  )
else()
  wut_create_wuhb(fatloader_u
    NAME "FATLoader U"
    SHORTNAME "FATLoader U"
    AUTHOR "FATLoader U"
  )
endif()
