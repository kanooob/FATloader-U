FROM devkitpro/devkitppc:latest

RUN git clone --depth 1 https://github.com/wiiu-env/libmocha.git /tmp/libmocha && \
    make -C /tmp/libmocha && \
    make -C /tmp/libmocha install && \
    rm -rf /tmp/libmocha

WORKDIR /project
COPY . /project

RUN mkdir -p build && cd build && \
    /opt/devkitpro/portlibs/wiiu/bin/powerpc-eabi-cmake .. || cmake -DCMAKE_TOOLCHAIN_FILE=/opt/devkitpro/cmake/WiiU.cmake .. && \
    make -j$(nproc)
