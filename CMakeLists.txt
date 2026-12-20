cmake_minimum_required(VERSION 3.16)
project(fatloader_u VERSION 0.11.1 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT DEFINED ENV{DEVKITPRO})
  message(FATAL_ERROR "DEVKITPRO non defini. Utilisez ./build.sh ou l'image Docker devkitpro/devkitppc.")
endif()

add_executable(fatloader_u
  src/main.cpp
  src/fs/fat32_scanner.cpp
  src/fs/fat32_splitter.cpp
  src/launcher/title_launcher.cpp
  src/ui/gamepad_ui.cpp
)

target_include_directories(fatloader_u PRIVATE src)

target_link_libraries(fatloader_u PRIVATE
  wut
  mocha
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
