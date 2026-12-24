FROM devkitpro/devkitppc:latest

ENV WUT_ROOT=/opt/devkitpro/wut

RUN git clone --depth 1 https://github.com/wiiu-env/libmocha.git /tmp/libmocha && \
    make -C /tmp/libmocha -j$(nproc) && \
    make -C /tmp/libmocha install && \
    rm -rf /tmp/libmocha && \
    find /opt/devkitpro -name "mocha.h" -o -name "libmocha.a"

WORKDIR /project
COPY . /project

RUN mkdir -p build && cd build && \
    (command -v powerpc-eabi-cmake >/dev/null 2>&1 && powerpc-eabi-cmake .. || cmake -DCMAKE_TOOLCHAIN_FILE=/opt/devkitpro/cmake/WiiU.cmake ..) && \
    make -j$(nproc)
